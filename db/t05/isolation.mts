// T05 — isolation levels on the same race (store 201, DEMO-0010 set to 20 units, 50 buyers).
//   a. the real checkout (locks FOR UPDATE) under READ COMMITTED and REPEATABLE READ:
//      the same correct result. A locking read sees the latest committed row at any level.
//   b. a naive read-modify-write without a lock (SELECT stock; UPDATE stock = <value read − 1>) under
//      READ COMMITTED, REPEATABLE READ and SERIALIZABLE:
//      RC and RR oversell and lose updates. Their plain SELECT reads without a lock, so everyone sees 20.
//      SERIALIZABLE turns that SELECT into a shared lock: the race becomes deadlocks, and only the retries make it right.
// Part b writes only the stock of DEMO-0010; part a writes orders. Both are restored (restoreDemo + assertGapFree),
// and S201-00000001 is untouched.
//   cd backend && npm run t05:isolation              (both parts)
//   npm run t05:isolation -- --part a | --part b     (one part, for the video)
import { closePool, demoContext, guardWindow, onDemo, pct, rttMs, save, setStock, STORE, stock, table, TUNNEL_NOTE, txEvents, warmBatchPool, withTransaction, logger, type Isolation } from "./lib.mts";
import { race, raceVerdict, type RaceResult } from "./race-core.mts";

guardWindow();
const pi = process.argv.indexOf("--part");
const PART = pi > 0 ? process.argv[pi + 1] : "ab";
const WORKERS = 50;
const STOCK = 20;

const ctx = await demoContext();
const P = ctx.products["DEMO-0010"]!;
const rtt = await rttMs();
console.log(`T05 isolation: ${WORKERS} buyers, ${STOCK} units of DEMO-0010 (id ${P}), store 201 · tunnel RTT ${rtt} ms`);

interface NaiveResult {
  isolation: Isolation;
  sold: number;
  soldOut: number;
  gaveUp: number;
  stockAfter: number;
  oversold: number;
  lostUpdates: number;
  deadlocks: number;
  lockWaitTimeouts: number;
  retries: number;
  msP50: number;
  msP95: number;
  wallMs: number;
}

/** Part b: one buyer = SELECT stock (plain read), then UPDATE stock = read − 1. No FOR UPDATE, no `stock >= 1` guard. */
async function naive(isolation: Isolation): Promise<NaiveResult> {
  await setStock(P, STOCK);
  await warmBatchPool(WORKERS);
  const label = `t05-naive-${isolation}`;
  const log = logger.child({ script: "t05-isolation" });
  let go!: () => void;
  const start = new Promise<void>((r) => (go = r));
  const runs = Array.from({ length: WORKERS }, async () => {
    await start;
    const t0 = performance.now();
    try {
      const sold = await withTransaction(
        async (conn: { query: (s: string, a?: unknown[]) => Promise<unknown> }) => {
          const [rows] = (await conn.query(`SELECT stock_qty FROM products WHERE store_id = ${STORE} AND id = ?`, [P])) as [{ stock_qty: number }[]];
          const seen = Number(rows[0]?.stock_qty);
          if (seen < 1) return false; // sold out, as this transaction sees it
          await conn.query(`UPDATE products SET stock_qty = ? WHERE store_id = ${STORE} AND id = ?`, [seen - 1, P]);
          return true;
        },
        { label, isolation, batch: true, maxAttempts: 6, log },
      );
      return { r: sold ? "sold" : "soldOut", ms: performance.now() - t0 };
    } catch {
      return { r: "gaveUp", ms: performance.now() - t0 };
    }
  });
  const w0 = performance.now();
  go();
  const out = await Promise.all(runs);
  const wallMs = Math.round(performance.now() - w0);
  const sold = out.filter((x) => x.r === "sold").length;
  const after = await stock(P);
  return {
    isolation,
    sold,
    soldOut: out.filter((x) => x.r === "soldOut").length,
    gaveUp: out.filter((x) => x.r === "gaveUp").length,
    stockAfter: after,
    oversold: Math.max(0, sold - STOCK),
    lostUpdates: sold - (STOCK - after), // decrements that a later write overwrote
    deadlocks: txEvents.deadlocks[label] ?? 0,
    lockWaitTimeouts: txEvents.lockWaits[label] ?? 0,
    retries: txEvents.retries[label] ?? 0,
    msP50: pct(out.map((x) => x.ms), 50),
    msP95: pct(out.map((x) => x.ms), 95),
    wallMs,
  };
}

const partA: (RaceResult & { verdict: string[] })[] = [];
const partB: NaiveResult[] = [];
let kept = "";
try {
  if (PART.includes("a")) {
    for (const iso of ["READ COMMITTED", "REPEATABLE READ"] as Isolation[]) {
      const { value, restored } = await onDemo(() => race({ ...ctx, productId: P, stockN: STOCK, workers: WORKERS, isolation: iso, tag: `iso-${Date.now()}-${iso.replace(" ", "")}` }));
      partA.push({ ...value, verdict: raceVerdict(value) });
      kept = restored.kept;
      console.log(`a. checkout ${iso}: ${value.ok} ok, ${value.outOfStock} × 409, stock ${value.stockAfter}, ${value.wallMs} ms`);
    }
  }
  if (PART.includes("b")) {
    const { restored } = await onDemo(async () => {
      for (const iso of ["READ COMMITTED", "REPEATABLE READ", "SERIALIZABLE"] as Isolation[]) {
        const r = await naive(iso);
        partB.push(r);
        console.log(`b. naive ${iso}: sold ${r.sold}, stock ${r.stockAfter}, oversold ${r.oversold}, lost updates ${r.lostUpdates}, deadlocks ${r.deadlocks}`);
      }
    });
    kept = restored.kept;
  }
} finally {
  await closePool();
}

const tA = table(
  ["checkout isolation", "201 ok", "409", "other", "stock after", "numbers consecutive+unique", "gap-free (live)", "deadlocks 1213", "lock-wait 1205", "retries", "gave up", "ms ok p50/p95", "wall ms", "result"],
  partA.map((r) => [r.isolation, r.ok, r.outOfStock, Object.keys(r.other).length ? JSON.stringify(r.other) : 0, r.stockAfter, r.consecutive && r.unique, r.gapFree, r.deadlocks, r.lockWaitTimeouts, r.retries, r.retriesExhausted, `${r.msOk.p50} / ${r.msOk.p95}`, r.wallMs, r.verdict.length ? `FAIL: ${r.verdict.join("; ")}` : "PASS"]),
);
const tB = table(
  ["naive RMW isolation", "sold", "said sold out", "gave up", "stock after", "oversold", "lost updates", "deadlocks 1213", "lock-wait 1205", "retries", "ms p50/p95", "wall ms", "outcome"],
  partB.map((r) => [r.isolation, r.sold, r.soldOut, r.gaveUp, r.stockAfter, r.oversold, r.lostUpdates, r.deadlocks, r.lockWaitTimeouts, r.retries, `${r.msP50} / ${r.msP95}`, r.wallMs, r.oversold || r.lostUpdates ? "WRONG: oversold / lost updates" : r.gaveUp ? `consistent, but ${r.gaveUp} buyers failed with ${r.stockAfter} units left` : "correct"]),
);
if (partA.length) console.log(`\n${tA}`);
if (partB.length) console.log(`\n${tB}`);
console.log("");

const md = [
  "# T05 — isolation levels on the same stock race (store 201)",
  "",
  `Run ${new Date().toISOString()} · \`cd backend && npm run t05:isolation${PART !== "ab" ? ` -- --part ${PART}` : ""}\` · db/t05/isolation.mts`,
  "",
  `${WORKERS} buyers start together for 1 unit each of DEMO-0010, whose stock is set to ${STOCK} first.`,
  "",
  ...(partA.length
    ? [
        "## a. The real checkout (FOR UPDATE) under READ COMMITTED and REPEATABLE READ",
        "",
        "The isolation level is an internal option of `checkout()` used only by this script. POST /api/checkout",
        "always runs READ COMMITTED: its body schema has no such field, and a test checks that one sent anyway",
        "is ignored.",
        "",
        tA,
        "",
        "Same result at both levels. The checkout does a *locking* read (`SELECT … FOR UPDATE`), which reads the",
        "latest committed version of the row whatever the isolation level. So each buyer sees the stock the",
        "previous one left. REPEATABLE READ adds nothing here: there are no repeated plain reads, and the locked",
        "rows are found by primary key, so there are no gap locks. The project keeps READ COMMITTED: the same",
        "correctness, and no next-key or gap locks anywhere else in the transaction.",
        "",
      ]
    : []),
  ...(partB.length
    ? [
        "## b. A naive read-modify-write (no lock) under three levels",
        "",
        "Each buyer: `SELECT stock_qty …` (plain read), then `UPDATE products SET stock_qty = <value read − 1> …`.",
        "There is no `FOR UPDATE` and no `stock_qty >= 1` guard. This is the classic lost update. It is not code",
        "the app runs; it is here to show what the checkout's locks prevent.",
        "",
        tB,
        "",
        "- **READ COMMITTED / REPEATABLE READ**: the plain SELECT takes no lock. Many buyers read the same value",
        "  before anyone writes, and each writes back its own value − 1. Units are sold more than once (oversold),",
        "  and most decrements are overwritten (lost updates). RR does not help: its snapshot even guarantees that",
        "  a transaction keeps reading the old value.",
        "- **SERIALIZABLE**: InnoDB turns the plain SELECT into `FOR SHARE`. Every buyer holds a shared lock, and",
        "  then all want the exclusive lock to write. That is a deadlock storm (1213): the victims are rolled back and",
        "  retry (db/tx.ts, up to 6 attempts). The data stays consistent: no oversell, no lost update, stock + sold = 20.",
        "  The price is deadlocks, retries, and buyers who gave up after the last attempt with an error, not a sold-out",
        "  answer, while units were still in stock. Consistent is not the same as usable.",
        "- The checkout gets the correct result without the storm, by taking the exclusive lock first",
        "  (`FOR UPDATE`, ascending id) and keeping the `stock_qty >= qty` guard in the UPDATE.",
        "",
      ]
    : []),
  `After the runs: restoreDemo + assertGapFree; ${"S201-00000001"}: ${kept}.`,
  "",
  `**Tunnel.** ${TUNNEL_NOTE(rtt)} In part b, the round trip between the SELECT and the UPDATE is exactly what lets so many buyers read the same value. A local database would show fewer lost updates, but still some: the error is in the logic, and only the size of the window changes.`,
  "",
].join("\n");
console.log(`evidence: ${save(`isolation${PART !== "ab" ? `-${PART}` : ""}`, md, { rtt, partA, partB })}`);
if (partA.some((r) => r.verdict.length)) process.exitCode = 1;
