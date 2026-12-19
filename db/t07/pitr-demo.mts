// T07 PITR drill, the application side (demo store 201 only). The server side (binlog copy, finding the bad
// transaction, the restore into shopdb_pitr, the repair) is run by the server admin with sudo; see
// docs/backup-recovery.md (Runbook -> PITR). Every step appends to evidence/t07/pitr_<date>.md.
//
//   (from backend/) npx tsx ../db/t07/pitr-demo.mts before     snapshot of store 201 (saved to evidence/t07/pitr_<date>_snapshot.json),
//                                  then 3 real checkouts (checkout(), 1 unit each)
//   (from backend/) npx tsx ../db/t07/pitr-demo.mts mistake    THE MISTAKE, as souqly_dba: UPDATE products SET price = 0 WHERE store_id = 201
//                                  (autocommit, expects 12 rows); prints the UTC time
//   (from backend/) npx tsx ../db/t07/pitr-demo.mts after      3 more checkouts (they must survive the recovery)
//   (from backend/) npx tsx ../db/t07/pitr-demo.mts state      prices and orders of store 201 now (read-only)
//   (from backend/) npx tsx ../db/t07/pitr-demo.mts restore    restoreDemo(snapshot) + assertGapFree; S201-00000001 must be unchanged
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { AppError, checkout, closePool, demo, demoContext, guardWindow, KEPT, logger, q, STORE } from "../t05/lib.mts";

guardWindow();
const ROOT = path.resolve(import.meta.dirname, "../..");
const DAY = new Date().toISOString().slice(0, 10);
const LOG = path.join(ROOT, "evidence/t07", `pitr_${DAY}.md`);
const SNAP = path.join(ROOT, "evidence/t07", `pitr_${DAY}_snapshot.json`);
const utc = () => new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
function out(s: string): void {
  console.log(s);
  fs.appendFileSync(LOG, s + "\n");
}

async function state(title: string): Promise<void> {
  const prices = await q<{ sku: string; price: string }>(
    "SELECT sku, price FROM products WHERE store_id = ? ORDER BY id",
    [STORE],
  );
  const orders = await q<{ order_number: string; status: string; total: string; created_at: Date }>(
    "SELECT order_number, status, total, created_at FROM orders WHERE store_id = ? ORDER BY id",
    [STORE],
  );
  const [seq] = await q<{ n: number }>("SELECT next_seq AS n FROM store_order_seq WHERE store_id = ?", [STORE]);
  out(`\n#### ${title} (${utc()})\n`);
  out(`prices: ${prices.map((p) => `${p.sku}=${p.price}`).join(", ")}`);
  out(`orders (${orders.length}): ${orders.map((o) => `${o.order_number} ${o.status} ${o.total}`).join(" · ")}`);
  out(`next_seq: ${seq?.n}`);
}

async function buy(n: number, tag: string): Promise<void> {
  const ctx = await demoContext();
  const skus = ["DEMO-0001", "DEMO-0002", "DEMO-0003"];
  const log = logger.child({ script: "t07-pitr" });
  for (let i = 0; i < n; i++) {
    const s = ctx.shoppers[i % ctx.shoppers.length]!;
    const pid = ctx.products[skus[i % skus.length]!]!;
    try {
      const r = await checkout({
        t: ctx.t,
        userId: s.userId,
        customerId: s.customerId,
        idemKey: `t07-pitr-${tag}-${Date.now()}-${i}`,
        request: { shipping: { city: "Hebron", country: "PS" }, payment: { provider: "card" } },
        lines: new Map([[pid, 1]]),
        device: "desktop",
        sessionId: `t07pitr${tag}`.padEnd(32, "0").slice(0, 32),
        log,
      });
      out(`- ${utc()} checkout ${tag} ${i + 1}: ${r.order.order_number} total ${String(r.order.total)}`);
    } catch (e) {
      out(`- ${utc()} checkout ${tag} ${i + 1}: FAILED ${e instanceof AppError ? e.code : String(e)}`);
      throw e;
    }
  }
}

const cmd = process.argv[2];
try {
  if (cmd === "before") {
    if (fs.existsSync(SNAP)) throw new Error(`${SNAP} exists: a drill is already in progress (restore it first)`);
    const [k] = await q<{ status: string }>("SELECT status FROM orders WHERE store_id = ? AND order_number = ?", [STORE, KEPT]);
    if (k?.status !== "fulfilled") throw new Error(`${KEPT} is not fulfilled`);
    const s = await demo.snapshotDemo();
    fs.writeFileSync(SNAP, JSON.stringify({ ...s, stock: [...s.stock], products: [...s.products] }, null, 2));
    out(`# T07 PITR drill, demo store ${STORE} (${DAY})\n`);
    out(`Snapshot saved: max order id ${s.maxOrderId}, max event id ${s.maxEventId}, next_seq ${s.nextSeq}.`);
    await state("1. before");
    out("\n#### 2. normal activity: 3 checkouts\n");
    await buy(3, "before");
  } else if (cmd === "mistake") {
    if (!fs.existsSync(SNAP)) throw new Error("run `before` first");
    const env = Object.fromEntries(
      fs
        .readFileSync(path.join(ROOT, "db/.env"), "utf8")
        .split(/\r?\n/)
        .filter((l) => /^[A-Z_0-9]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
    const dba = await mysql.createConnection({
      host: env.DB_HOST || "127.0.0.1",
      port: Number(env.DB_PORT || 13306),
      user: env.DBA_USER,
      password: env.DBA_PASSWORD,
      database: env.DB_NAME || "shopdb_full",
    });
    const [[t0]] = (await dba.query("SELECT DATE_FORMAT(UTC_TIMESTAMP(6), '%Y-%m-%d %H:%i:%s.%f') AS t")) as unknown as [[{ t: string }]];
    const [r] = (await dba.query("UPDATE products SET price = 0 WHERE store_id = ?", [STORE])) as unknown as [
      { affectedRows: number },
    ];
    await dba.end();
    out(`\n#### 3. THE MISTAKE (as souqly_dba, autocommit)\n`);
    out("```sql\nUPDATE products SET price = 0 WHERE store_id = 201;\n```");
    out(`server time just before: ${String(t0.t)} UTC · rows changed: ${r.affectedRows}`);
    if (r.affectedRows !== 12) out(`WARNING: expected 12 rows`);
    await state("after the mistake");
  } else if (cmd === "after") {
    out("\n#### 4. more activity after the mistake: 3 checkouts (must survive the recovery)\n");
    await buy(3, "after");
    await state("5. production before the recovery");
  } else if (cmd === "state") {
    await state(process.argv[3] ?? "state");
  } else if (cmd === "restore") {
    const raw = JSON.parse(fs.readFileSync(SNAP, "utf8"));
    const snap = { ...raw, stock: new Map(raw.stock), products: new Map(raw.products) };
    await state("before restoreDemo");
    await demo.restoreDemo(snap); // throws if not gap-free
    const left = await demo.demoCounts(snap);
    const [k] = await q<{ status: string }>("SELECT status FROM orders WHERE store_id = ? AND order_number = ?", [STORE, KEPT]);
    out(`\nrestoreDemo: rows left since the snapshot ${JSON.stringify(left)} · ${KEPT} ${k?.status} · assertGapFree OK`);
    await state("after restoreDemo");
    fs.renameSync(SNAP, SNAP.replace(".json", ".restored.json"));
  } else {
    console.error("usage: before | mistake | after | state | restore");
    process.exitCode = 2;
  }
} finally {
  await closePool();
}
