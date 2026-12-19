// T05 — 50 workers race for the last 20 units of one demo product (store 201), through the real checkout.
// Expected: exactly 20 orders, 30 × 409 OUT_OF_STOCK, stock 0 (never below), numbers consecutive and gap-free.
// Then everything is restored (restoreDemo + assertGapFree); S201-00000001 is not touched.
//   cd backend && npm run t05:race                 (one run, < 1 min)
//   npm run t05:race -- --runs 3 --stock 20 --workers 50
import { closePool, demoContext, guardWindow, onDemo, rttMs, save, table, TUNNEL_NOTE } from "./lib.mts";
import { race, raceVerdict, type RaceResult } from "./race-core.mts";

guardWindow();
const arg = (k: string, d: number) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const RUNS = arg("runs", 1);
const STOCK = arg("stock", 20);
const WORKERS = arg("workers", 50);
if (WORKERS > 50) throw new Error("at most 50 workers (one checkout-pool connection each; config caps the pool at 50)");

const ctx = await demoContext();
const product = ctx.products["DEMO-0010"]!; // "Demo Last Units Item"
const rtt = await rttMs();
console.log(`T05 race: ${WORKERS} workers, ${STOCK} units of DEMO-0010 (id ${product}), store 201, READ COMMITTED · tunnel RTT ${rtt} ms`);

const results: (RaceResult & { verdict: string[]; restored: { gapFree: boolean; kept: string } })[] = [];
try {
  for (let run = 1; run <= RUNS; run++) {
    const { value, restored } = await onDemo(() =>
      race({ ...ctx, productId: product, stockN: STOCK, workers: WORKERS, isolation: "READ COMMITTED", tag: `race-${Date.now()}-${run}` }),
    );
    results.push({ ...value, verdict: raceVerdict(value), restored });
    console.log(`run ${run}: ${value.ok} ok, ${value.outOfStock} × 409, stock ${value.stockAfter}, ${value.wallMs} ms ${raceVerdict(value).length ? "FAIL" : "PASS"}`);
  }
} finally {
  await closePool();
}

const rows = results.map((r, i) => [
  i + 1,
  r.workers,
  r.stockBefore,
  r.ok,
  r.outOfStock,
  Object.keys(r.other).length ? JSON.stringify(r.other) : 0,
  r.stockAfter,
  `${r.numbers[0]} … ${r.numbers.at(-1)}`,
  r.consecutive && r.unique,
  r.gapFree,
  r.deadlocks,
  r.lockWaitTimeouts,
  r.retries,
  r.retriesExhausted,
  `${r.msOk.p50} / ${r.msOk.p95} / ${r.msOk.max}`,
  `${r.ms409.p50} / ${r.ms409.p95}`,
  r.wallMs,
  r.restored.gapFree,
  r.verdict.length ? `FAIL: ${r.verdict.join("; ")}` : "PASS",
]);
const head = ["run", "workers", "stock", "201 ok", "409", "other", "stock after", "order numbers", "consecutive+unique", "gap-free (live)", "deadlocks 1213", "lock-wait 1205", "retries", "gave up", "ms ok p50/p95/max", "ms 409 p50/p95", "wall ms", "restored gap-free", "result"];
const t = table(head, rows);
console.log(`\n${t}\n`);

const md = [
  "# T05 — stock race on store 201 (real checkout, READ COMMITTED)",
  "",
  `Run ${new Date().toISOString()} · \`cd backend && npm run t05:race${process.argv.slice(2).length ? ` -- ${process.argv.slice(2).join(" ")}` : ""}\` · db/t05/race.mts`,
  "",
  `${WORKERS} workers start together (one checkout-pool connection each, opened before the start). Each calls the real`,
  `checkout() for 1 unit of DEMO-0010, whose stock is set to ${STOCK} first. The transaction locks the product row`,
  "`FOR UPDATE`, checks the stock under the lock, takes the store's next number (row lock on store_order_seq), writes",
  "the order, its item, the payment and the idempotency key, and decrements the stock (`AND stock_qty >= qty`).",
  "",
  t,
  "",
  "- **201 ok / 409**: orders created / refused with `OUT_OF_STOCK` (409). Nothing else may happen.",
  "- **order numbers**: the numbers taken, consecutive from the store's next number and unique. **gap-free (live)**:",
  "  `assertGapFree()` with the race's orders still in the table (n orders, highest number n, next_seq n + 1).",
  "- **deadlocks 1213 / lock-wait 1205 / retries / gave up**: the `tx_retry` and `tx_retries_exhausted` log lines of the",
  "  checkout transaction (db/tx.ts) during the run. The checkout pool waits at most 5 s for a row lock",
  "  (`DB_TX_LOCK_WAIT_S`, server default 50 s). With 50 buyers queued on one row, the last ones wait longer than that,",
  "  get 1205, and the whole transaction runs again from the start (rolled back first, so nothing is half-written).",
  "  This is the designed behaviour, not an error. It must end with 0 \"gave up\": a give-up would surface as a 500 in",
  "  \"other\".",
  "- **ms**: time of each worker's checkout() call, including the wait for the row lock.",
  "- **restored gap-free**: after `restoreDemo` (the race's rows removed, stock and next_seq put back), checked again,",
  `  and ${"S201-00000001"} unchanged (${results[0]?.restored.kept ?? "?"}).`,
  "",
  `**Tunnel.** ${TUNNEL_NOTE(rtt)}`,
  "",
  "Why it is correct: every buyer must take the same row lock before reading the stock, so the 50 transactions run",
  "their critical part one after another; each one sees the stock the previous one committed. The first 20 find a",
  "unit, the other 30 find 0 and roll back before taking a number, which is why the numbers stay consecutive.",
  "",
].join("\n");
console.log(`evidence: ${save("race", md, { rtt, results })}`);
if (results.some((r) => r.verdict.length)) process.exitCode = 1;
