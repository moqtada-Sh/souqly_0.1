// X2 replication lag on the server, measured on real checkouts in the DEMO store (201) only:
// snapshot -> checkouts -> restoreDemo + assertGapFree (onDemo), S201-00000001 unchanged.
//
//   (from backend/) npx tsx ../db/x2/lag.mts                 measure: 40 sequential checkouts + 3 bursts
//   (from backend/) npx tsx ../db/x2/lag.mts --load 4 5      load: one checkout every 5 s for 4 minutes (alert proofs)
//
// Lag per transaction comes from the replica itself, both timestamps from the same host clock:
//   performance_schema.replication_applier_status_by_worker:
//   LAST_APPLIED_TRANSACTION_END_APPLY_TIMESTAMP - LAST_APPLIED_TRANSACTION_ORIGINAL_COMMIT_TIMESTAMP
// = from the commit on the source to the end of the apply on the replica (receive + relay log + apply).
// The checkout's GTID is the newest of the source's gtid_executed (no other writer while this runs: the API is not
// started by it, and the binlog copy's FLUSH BINARY LOGS writes no transaction). WAIT_FOR_EXECUTED_GTID_SET on the
// replica then waits server side until that GTID is applied. Reads only on the replica (souqly_dba, 13307).
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { checkout, closePool, demoContext, guardWindow, logger, onDemo, pct, setStock, table } from "../t05/lib.mts";

guardWindow();
const ROOT = path.resolve(import.meta.dirname, "../..");
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
// TLS to both: a fresh server (the replica) has no cached caching_sha2 hash, so the first login needs TLS or an RSA key
// exchange. The certificates are MySQL's self-generated ones; the link is the SSH tunnel to 127.0.0.1.
const conn = (port: number) => mysql.createConnection({
  host: env.DB_HOST || "127.0.0.1", port, user: env.DBA_USER, password: env.DBA_PASSWORD,
  database: env.DB_NAME || "shopdb_full", dateStrings: true, ssl: { rejectUnauthorized: false },
});
const source = await conn(Number(env.DB_PORT || 13306));
const replica = await conn(Number(process.env.REPLICA_PORT || 13307));
type Row = Record<string, any>;
const one = async (c: mysql.Connection, sql: string, args: unknown[] = []) =>
  ((await c.query(sql, args)) as unknown as [Row[]])[0][0]!;

const [ro] = [await one(replica, "SELECT @@server_id AS id, @@super_read_only AS sro, @@server_uuid AS uuid")];
if (Number(ro.id) !== 2 || Number(ro.sro) !== 1) throw new Error(`13307 is not the replica: ${JSON.stringify(ro)}`);

/** Newest GTID of the source: "uuid:1-57" -> "uuid:57" (single source uuid since GTID went on). */
async function lastGtid(): Promise<string> {
  const set = String((await one(source, "SELECT @@global.gtid_executed AS g")).g).replace(/\s/g, "");
  const m = /^([0-9a-f-]{36}):(?:\d+-)?(\d+)$/.exec(set);
  if (!m) throw new Error(`unexpected gtid_executed: ${set}`);
  return `${m[1]}:${m[2]}`;
}

/** Wait (server side, at most 30 s) until the replica has applied `gtid`, then its apply lag in ms. */
async function lagOf(gtid: string): Promise<{ lagMs: number | null; waitedOk: boolean }> {
  const w = await one(replica, "SELECT WAIT_FOR_EXECUTED_GTID_SET(?, 30) AS r", [gtid]);
  const r = await one(
    replica,
    `SELECT TIMESTAMPDIFF(MICROSECOND, LAST_APPLIED_TRANSACTION_ORIGINAL_COMMIT_TIMESTAMP,
            LAST_APPLIED_TRANSACTION_END_APPLY_TIMESTAMP) AS us
       FROM performance_schema.replication_applier_status_by_worker WHERE LAST_APPLIED_TRANSACTION = ?
     UNION ALL SELECT NULL LIMIT 1`,
    [gtid],
  );
  return { lagMs: r.us == null ? null : Number(r.us) / 1000, waitedOk: Number(w.r) === 0 };
}

const ctx = await demoContext();
const pid = ctx.products["DEMO-0004"]!;
let seq = 0;
const buy = (shopper = ctx.shoppers[0]!) =>
  checkout({
    t: ctx.t, userId: shopper.userId, customerId: shopper.customerId, idemKey: `x2-lag-${Date.now()}-${seq++}`,
    request: { shipping: { city: "Hebron", country: "PS" }, payment: { provider: "card" } },
    lines: new Map([[pid, 1]]), device: "desktop", sessionId: "x2lag".padEnd(32, "0"), log: logger.child({ script: "x2-lag" }),
  });
const sbs = async () => {
  const [rows] = (await replica.query("SHOW REPLICA STATUS")) as unknown as [Row[]];
  return rows[0]?.Seconds_Behind_Source ?? null;
};

const load = process.argv.indexOf("--load");
const started = new Date().toISOString().slice(0, 19);
const out: string[] = [];

if (load > 0) {
  // ---- load mode: steady checkouts while an alert is being proved (SOURCE_DELAY / STOP REPLICA SQL_THREAD) ----
  const minutes = Number(process.argv[load + 1] ?? 4);
  const every = Number(process.argv[load + 2] ?? 5);
  const rows: (string | number)[][] = [];
  const { restored } = await onDemo(async () => {
    await setStock(pid, 100_000);
    const end = Date.now() + minutes * 60_000;
    while (Date.now() < end) {
      const r = await buy();
      rows.push([new Date().toISOString().slice(11, 19), String(r.order.order_number), String(await sbs())]);
      console.log(rows.at(-1)!.join("  "));
      await new Promise((res) => setTimeout(res, every * 1000));
    }
  });
  out.push(`# Replica load run (${started} UTC): one checkout every ${every} s for ${minutes} min, store 201`, "",
    table(["time (UTC)", "order", "Seconds_Behind_Source"], rows), "",
    `Restored: gap-free ${restored.gapFree}, ${restored.kept}.`);
} else {
  // ---- measure mode ----
  const N = 40;
  const seqLag: number[] = [];
  const burstRows: (string | number)[][] = [];
  let missing = 0;
  const { restored } = await onDemo(async () => {
    await setStock(pid, 100_000);
    for (let i = 0; i < N; i++) {
      await buy();
      const g = await lastGtid();
      const { lagMs, waitedOk } = await lagOf(g);
      if (!waitedOk) throw new Error(`replica did not apply ${g} within 30 s`);
      if (lagMs == null) missing++;
      else seqLag.push(lagMs);
    }
    for (let b = 1; b <= 3; b++) {
      const t0 = performance.now();
      const res = await Promise.allSettled(ctx.shoppers.map((s) => buy(s)));
      const ok = res.filter((r) => r.status === "fulfilled").length;
      const g = await lastGtid();
      const w0 = performance.now();
      const { waitedOk } = await lagOf(g);
      const [workers] = (await replica.query(
        `SELECT WORKER_ID AS w, TIMESTAMPDIFF(MICROSECOND, LAST_APPLIED_TRANSACTION_ORIGINAL_COMMIT_TIMESTAMP,
                LAST_APPLIED_TRANSACTION_END_APPLY_TIMESTAMP) / 1000 AS ms
           FROM performance_schema.replication_applier_status_by_worker ORDER BY WORKER_ID`,
      )) as unknown as [Row[]];
      burstRows.push([b, `${ok}/${ctx.shoppers.length}`, Math.round(w0 - t0),
        workers.map((x) => `w${x.w}: ${x.ms == null ? "-" : Number(x.ms).toFixed(1)}`).join(", "),
        waitedOk ? "yes" : "NO"]);
    }
  });
  out.push(
    `# Replication lag on the server (${started} UTC)`, "",
    "Source: production mysqld (3306). Replica: second mysqld on the same host (3307), GTID auto position over SSL,",
    "2 parallel workers. Writes: real checkouts (the app's checkout service, one transaction each) in demo store 201,",
    "restored afterwards. Lag = END_APPLY − ORIGINAL_COMMIT of that GTID on the replica (one host clock).", "",
    `## ${N} sequential checkouts`, "",
    table(["n", "p50 ms", "p95 ms", "max ms", "min ms", "not matched"], [[seqLag.length, pct(seqLag, 50), pct(seqLag, 95),
      Math.round(Math.max(...seqLag) * 10) / 10, Math.round(Math.min(...seqLag) * 10) / 10, missing]]), "",
    `## Bursts: ${ctx.shoppers.length} checkouts at once (same product, row lock queue)`, "",
    table(["burst", "committed", "burst ms (through the tunnel)", "last tx per worker: lag ms", "applied"], burstRows), "",
    `Seconds_Behind_Source after the run: ${await sbs()}.`,
    `Restored: gap-free ${restored.gapFree}, ${restored.kept}.`,
  );
}
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const file = path.join(ROOT, "evidence", "x2", `lag_${load > 0 ? "load_" : ""}${stamp}.md`);
fs.writeFileSync(file, out.join("\n") + "\n");
console.log(out.join("\n"));
console.log(`\n-> ${path.relative(ROOT, file)}`);
await source.end();
await replica.end();
await closePool();
