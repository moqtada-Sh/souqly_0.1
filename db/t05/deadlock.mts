// T05 — a real deadlock, reproduced, captured, then removed by a fixed lock order.
// Two demo products of store 201: A = DEMO-0001, B = DEMO-0002. Each pair = two transactions at the same time.
//   1. opposite order  T1: A then B · T2: B then A, both hold their first lock before asking for the second
//                      → InnoDB sees the cycle and kills one: ERROR 1213. SHOW ENGINE INNODB STATUS is captured.
//   2. fixed order     T1 and T2 both lock A then B (ascending id) → the second one waits, then runs: no deadlock.
//   3. opposite order + retry (db/tx.ts withTransaction): the victim is rolled back and runs again → both commit.
//   4. the real checkout with reversed carts ([A,B] and [B,A]): it locks in ascending id order → 0 deadlocks.
// Phases 1–3 only read with locks (SELECT … FOR UPDATE) and roll back or commit nothing. Phase 4 writes orders on
// store 201, all removed afterwards (restoreDemo + assertGapFree; S201-00000001 untouched).
//   cd backend && npm run t05:deadlock        (5 pairs per phase, about 30 s: the live demo)
//   npm run t05:deadlock -- --pairs 20        (the evidence run)
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { AppError, checkout, closePool, demoContext, getPool, guardWindow, logger, onDemo, rttMs, save, STORE, table, TUNNEL_NOTE, txEvents, warmBatchPool, withTransaction } from "./lib.mts";

guardWindow();
const i = process.argv.indexOf("--pairs");
const PAIRS = i > 0 ? Number(process.argv[i + 1]) : 5;
const LOCK = `SELECT id, stock_qty FROM products WHERE store_id = ${STORE} AND id = ? FOR UPDATE`;

const ctx = await demoContext();
const A = ctx.products["DEMO-0001"]!;
const B = ctx.products["DEMO-0002"]!;
const rtt = await rttMs();
console.log(`T05 deadlock: A = DEMO-0001 (id ${A}), B = DEMO-0002 (id ${B}), store 201 · ${PAIRS} pairs per phase · tunnel RTT ${rtt} ms`);

// The DBA user (PROCESS privilege) reads SHOW ENGINE INNODB STATUS; it is never used for the transactions.
const dbEnv = Object.fromEntries(
  fs
    .readFileSync(path.resolve(import.meta.dirname, "../.env"), "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const dba = await mysql.createConnection({
  host: dbEnv.DB_HOST || "127.0.0.1",
  port: Number(dbEnv.DB_PORT || 13306),
  user: dbEnv.DBA_USER,
  password: dbEnv.DBA_PASSWORD,
  database: dbEnv.DB_NAME || "shopdb_full",
});
async function latestDeadlock(): Promise<string> {
  const [rows] = (await dba.query("SHOW ENGINE INNODB STATUS")) as unknown as [{ Status: string }[]];
  const s = rows[0]?.Status ?? "";
  const from = s.indexOf("LATEST DETECTED DEADLOCK");
  if (from < 0) return "";
  const to = s.indexOf("\n------------\nTRANSACTIONS", from);
  return s.slice(s.lastIndexOf("\n", from - 2) + 1, to > 0 ? to : undefined).trim();
}

type Conn = Awaited<ReturnType<ReturnType<typeof getPool>["getConnection"]>>;
async function begin(): Promise<{ c: Conn; id: number }> {
  const c = await getPool().getConnection();
  await c.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
  await c.query("START TRANSACTION");
  const [[r]] = (await c.query("SELECT CONNECTION_ID() AS id")) as unknown as [[{ id: number }]];
  return { c, id: Number(r.id) };
}
const errno = (e: unknown) => (e as { errno?: number }).errno;

interface PhaseRow {
  phase: string;
  pairs: number;
  transactions: number;
  deadlocks: number;
  retries: number;
  committed: number;
  failed: number;
  ms: number;
}
const rows: PhaseRow[] = [];
let captured = "";
let capturedIds: number[] = [];

/** Phases 1 and 2: raw transactions, no retry. `order2` is T2's lock order. */
async function rawPair(order2: [number, number]): Promise<{ deadlocks: number; ids: number[] }> {
  const t1 = await begin();
  const t2 = await begin();
  let deadlocks = 0;
  try {
    const opposite = order2[0] !== A;
    if (opposite) {
      // both take their first lock, then both ask for the other one: a cycle
      await Promise.all([t1.c.query(LOCK, [A]), t2.c.query(LOCK, [order2[0]])]);
      const r = await Promise.allSettled([t1.c.query(LOCK, [B]), t2.c.query(LOCK, [order2[1]])]);
      deadlocks = r.filter((x) => x.status === "rejected" && errno(x.reason) === 1213).length;
      const other = r.filter((x) => x.status === "rejected" && errno(x.reason) !== 1213);
      if (other.length) throw (other[0] as PromiseRejectedResult).reason;
    } else {
      // same order: whichever gets A first runs to the end and releases; the other waits on A, then runs.
      // No cycle is possible. Each ends its own transaction, so the waiter is never left behind.
      const run = async (t: { c: Conn }) => {
        await t.c.query(LOCK, [order2[0]]);
        await t.c.query(LOCK, [order2[1]]);
        await t.c.query("ROLLBACK");
      };
      const r = await Promise.allSettled([run(t1), run(t2)]);
      deadlocks = r.filter((x) => x.status === "rejected" && errno(x.reason) === 1213).length;
      const other = r.filter((x) => x.status === "rejected" && errno(x.reason) !== 1213);
      if (other.length) throw (other[0] as PromiseRejectedResult).reason;
    }
  } finally {
    for (const t of [t1, t2]) {
      await t.c.query("ROLLBACK").catch(() => undefined); // read-only: nothing to keep
      t.c.release();
    }
  }
  return { deadlocks, ids: [t1.id, t2.id] };
}

async function phaseRaw(name: string, order2: [number, number]) {
  const t0 = performance.now();
  let deadlocks = 0;
  for (let p = 0; p < PAIRS; p++) {
    const r = await rawPair(order2);
    deadlocks += r.deadlocks;
    if (r.deadlocks && !captured) {
      captured = await latestDeadlock();
      capturedIds = r.ids;
    }
  }
  rows.push({ phase: name, pairs: PAIRS, transactions: 2 * PAIRS, deadlocks, retries: 0, committed: 2 * PAIRS - deadlocks, failed: deadlocks, ms: Math.round(performance.now() - t0) });
}

/** Phase 3: opposite order inside withTransaction; the barrier only on the first attempt (that is the collision). */
async function phaseRetry() {
  const t0 = performance.now();
  const label = "t05-opposite-retry";
  const before = { r: txEvents.retries[label] ?? 0, d: txEvents.deadlocks[label] ?? 0 };
  let committed = 0;
  let failed = 0;
  const log = logger.child({ script: "t05-deadlock" });
  for (let p = 0; p < PAIRS; p++) {
    let arrive = 0;
    let release!: () => void;
    const barrier = new Promise<void>((r) => (release = r));
    const tx = (first: number, second: number) =>
      withTransaction(
        async (conn: Conn, attempt: number) => {
          await conn.query(LOCK, [first]);
          if (attempt === 1) {
            if (++arrive === 2) release();
            await barrier;
          }
          await conn.query(LOCK, [second]);
          return true;
        },
        { label, isolation: "READ COMMITTED", maxAttempts: 4, log },
      );
    const r = await Promise.allSettled([tx(A, B), tx(B, A)]);
    committed += r.filter((x) => x.status === "fulfilled").length;
    failed += r.filter((x) => x.status === "rejected").length;
  }
  rows.push({
    phase: "3. opposite order + retry (db/tx.ts)",
    pairs: PAIRS,
    transactions: 2 * PAIRS,
    deadlocks: (txEvents.deadlocks[label] ?? 0) - before.d,
    retries: (txEvents.retries[label] ?? 0) - before.r,
    committed,
    failed,
    ms: Math.round(performance.now() - t0),
  });
}

/** Phase 4: the real checkout, carts in opposite orders, pairs at the same time (writes, inside onDemo). */
async function phaseCheckout() {
  const t0 = performance.now();
  const before = { r: txEvents.retries.checkout ?? 0, d: txEvents.deadlocks.checkout ?? 0 };
  let committed = 0;
  let failed = 0;
  const log = logger.child({ script: "t05-deadlock" });
  await warmBatchPool(2);
  const stamp = Date.now();
  for (let p = 0; p < PAIRS; p++) {
    const buy = (lines: [number, number][], k: number) => {
      const s = ctx.shoppers[(2 * p + k) % ctx.shoppers.length]!;
      return checkout({
        t: ctx.t,
        userId: s.userId,
        customerId: s.customerId,
        idemKey: `t05-dl-${stamp}-${p}-${k}`,
        request: { shipping: { city: "Hebron", country: "PS" }, payment: { provider: "card" } },
        lines: new Map(lines),
        device: "desktop",
        sessionId: "t05deadlock".padEnd(32, "0"),
        log,
      });
    };
    const r = await Promise.allSettled([buy([[A, 1], [B, 1]], 0), buy([[B, 1], [A, 1]], 1)]);
    committed += r.filter((x) => x.status === "fulfilled").length;
    for (const x of r) if (x.status === "rejected") { failed++; console.error(x.reason instanceof AppError ? x.reason.code : x.reason); }
  }
  rows.push({
    phase: "4. real checkout, carts [A,B] and [B,A]",
    pairs: PAIRS,
    transactions: 2 * PAIRS,
    deadlocks: (txEvents.deadlocks.checkout ?? 0) - before.d,
    retries: (txEvents.retries.checkout ?? 0) - before.r,
    committed,
    failed,
    ms: Math.round(performance.now() - t0),
  });
}

let restored = { gapFree: false, kept: "" };
try {
  await phaseRaw("1. opposite order (A→B / B→A)", [B, A]);
  console.log(`phase 1: ${rows[0]!.deadlocks} deadlocks in ${PAIRS} pairs`);
  await phaseRaw("2. fixed order (A→B / A→B)", [A, B]);
  console.log(`phase 2: ${rows[1]!.deadlocks} deadlocks in ${PAIRS} pairs`);
  await phaseRetry();
  console.log(`phase 3: ${rows[2]!.committed}/${2 * PAIRS} committed after ${rows[2]!.retries} retries`);
  restored = (await onDemo(phaseCheckout)).restored;
  console.log(`phase 4: ${rows[3]!.committed}/${2 * PAIRS} orders, ${rows[3]!.deadlocks} deadlocks (then restored)`);
} finally {
  await dba.end();
  await closePool();
}

const t = table(
  ["phase", "pairs", "transactions", "deadlocks 1213", "retries", "committed / done", "failed", "ms"],
  rows.map((r) => [r.phase, r.pairs, r.transactions, r.deadlocks, r.retries, r.committed, r.failed, r.ms]),
);
console.log(`\n${t}\n`);
const ok =
  rows[0]!.deadlocks === PAIRS && rows[1]!.deadlocks === 0 && rows[2]!.failed === 0 && rows[3]!.deadlocks === 0 && rows[3]!.failed === 0 && restored.gapFree;
console.log(ok ? "PASS: deadlock in every opposite-order pair, none with the fixed order, none in the checkout; store 201 restored gap-free" : "FAIL");
const ours = capturedIds.every((id) => captured.includes(`MySQL thread id ${id},`));
console.log(`SHOW ENGINE INNODB STATUS: LATEST DETECTED DEADLOCK captured (${captured.length} chars), threads ${capturedIds.join(" + ")} ${ours ? "found in it" : "NOT found"}`);

const md = [
  "# T05 — deadlock reproduced, captured, removed by a fixed lock order (store 201)",
  "",
  `Run ${new Date().toISOString()} · \`cd backend && npm run t05:deadlock${PAIRS !== 5 ? ` -- --pairs ${PAIRS}` : ""}\` · db/t05/deadlock.mts`,
  "",
  `A = DEMO-0001 (id ${A}), B = DEMO-0002 (id ${B}). Lock statement: \`${LOCK.replace("?", "<A|B>")}\`, READ COMMITTED.`,
  "",
  t,
  "",
  "1. **Opposite order.** T1 locks A, T2 locks B, both wait until the other holds its first lock; then T1 asks for B",
  "   and T2 for A. That is a cycle: InnoDB's deadlock detector rolls one of them back at once with",
  "   `ERROR 1213 (40001) Deadlock found when trying to get lock` (expected: one per pair).",
  "2. **Fixed order** (ascending id, the checkout's rule). Both lock A first, so T2 waits on A until T1 has finished.",
  "   A cycle cannot form; no deadlock.",
  "3. **Opposite order + retry.** The same collision inside `withTransaction` (db/tx.ts): the victim is rolled back,",
  "   waits a jittered backoff and runs again. Every transaction ends committed, at the price of one retry per pair.",
  "4. **The real checkout** with the two carts in opposite orders. `LOCK_PRODUCTS` is",
  "   `… WHERE id IN (?) AND store_id = ? ORDER BY id FOR UPDATE` with `FORCE INDEX (PRIMARY)`, so both lock A then B.",
  "   No deadlock, no retry. Its orders were removed afterwards (restoreDemo + assertGapFree).",
  `   ${"S201-00000001"} after the restore: ${restored.kept}.`,
  "",
  `**Tunnel.** ${TUNNEL_NOTE(rtt)}`,
  "",
  "## SHOW ENGINE INNODB STATUS — LATEST DETECTED DEADLOCK (first deadlock of phase 1)",
  "",
  `Read with the DBA user right after the deadlock. The two sessions of the pair were MySQL threads ${capturedIds.join(" and ")} (\`CONNECTION_ID()\`); ${ours ? "both appear below, so this is our deadlock, not another session's." : "WARNING: they were not found below."}`,
  "",
  "```",
  captured,
  "```",
  "",
].join("\n");
console.log(`evidence: ${save("deadlock", md, { rtt, pairs: PAIRS, rows, capturedIds, deadlockSection: captured })}`);
if (!ok || !ours) process.exitCode = 1;
