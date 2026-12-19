// The stock race: N workers, each buying 1 unit of the same demo product at the same moment through the real
// checkout() (the T04 transaction: products locked FOR UPDATE, stock checked under the lock, per-store number).
// Used by race.mts and isolation.mts. Must run inside onDemo() (lib.mts): it writes orders on store 201.
import { AppError, checkout, demo, gapFreeNow, logger, pct, setStock, stock, txEvents, warmBatchPool, type Isolation, type Shopper } from "./lib.mts";

export interface RaceResult {
  isolation: Isolation;
  workers: number;
  stockBefore: number;
  ok: number;
  outOfStock: number;
  other: Record<string, number>;
  stockAfter: number;
  orders: number;
  payments: number;
  idempotencyKeys: number;
  numbers: string[];
  consecutive: boolean;
  unique: boolean;
  gapFree: boolean;
  deadlocks: number;
  lockWaitTimeouts: number;
  retries: number;
  retriesExhausted: number;
  msOk: { p50: number; p95: number; max: number };
  ms409: { p50: number; p95: number; max: number };
  wallMs: number;
}

export async function race(opts: {
  t: { storeId: number; tenantId: number };
  shoppers: Shopper[];
  productId: number;
  stockN: number;
  workers: number;
  isolation: Isolation;
  tag: string;
}): Promise<RaceResult> {
  const { t, shoppers, productId, stockN, workers, isolation, tag } = opts;
  const snap = await demo.snapshotDemo(); // to count this race's rows only
  await setStock(productId, stockN);
  await warmBatchPool(workers);
  const before = {
    retries: txEvents.retries.checkout ?? 0,
    deadlocks: txEvents.deadlocks.checkout ?? 0,
    lockWaits: txEvents.lockWaits.checkout ?? 0,
    exhausted: txEvents.exhausted.checkout ?? 0,
  };
  const log = logger.child({ script: "t05-race" });

  let go!: () => void;
  const start = new Promise<void>((r) => (go = r));
  const runs = Array.from({ length: workers }, async (_, i) => {
    const s = shoppers[i % shoppers.length]!;
    await start;
    const t0 = performance.now();
    try {
      const r = await checkout(
        {
          t,
          userId: s.userId,
          customerId: s.customerId,
          idemKey: `t05-${tag}-${i}`.slice(0, 64),
          request: { shipping: { city: "Hebron", country: "PS" }, payment: { provider: "card" } },
          lines: new Map([[productId, 1]]),
          device: "desktop",
          sessionId: `t05${tag}`.padEnd(32, "0").slice(0, 32),
          log,
        },
        { isolation },
      );
      return { status: 201, code: "", ms: performance.now() - t0, number: String(r.order.order_number) };
    } catch (e) {
      const status = e instanceof AppError ? e.status : 500;
      const code = e instanceof AppError ? e.code : String((e as { code?: string; message?: string }).code ?? (e as Error).message);
      return { status, code, ms: performance.now() - t0, number: "" };
    }
  });
  const w0 = performance.now();
  go();
  const out = await Promise.all(runs);
  const wallMs = Math.round(performance.now() - w0);

  const ok = out.filter((r) => r.status === 201);
  const oos = out.filter((r) => r.status === 409 && r.code === "OUT_OF_STOCK");
  const other: Record<string, number> = {};
  for (const r of out) if (r.status !== 201 && !(r.status === 409 && r.code === "OUT_OF_STOCK")) other[`${r.status} ${r.code}`] = (other[`${r.status} ${r.code}`] ?? 0) + 1;

  const counts = await demo.demoCounts(snap);
  const seqs = ok.map((r) => Number(r.number.split("-")[1])).sort((a, b) => a - b);
  const consecutive = seqs.every((n, i) => n === snap.nextSeq + i);
  const ms = (xs: number[]) => ({ p50: pct(xs, 50), p95: pct(xs, 95), max: pct(xs, 100) });
  return {
    isolation,
    workers,
    stockBefore: stockN,
    ok: ok.length,
    outOfStock: oos.length,
    other,
    stockAfter: await stock(productId),
    orders: Number(counts.orders),
    payments: Number(counts.payments),
    idempotencyKeys: Number(counts.idempotency_keys),
    numbers: ok.map((r) => r.number).sort(),
    consecutive,
    unique: new Set(seqs).size === seqs.length,
    gapFree: await gapFreeNow(), // live, with the race's orders still there
    deadlocks: (txEvents.deadlocks.checkout ?? 0) - before.deadlocks,
    lockWaitTimeouts: (txEvents.lockWaits.checkout ?? 0) - before.lockWaits,
    retries: (txEvents.retries.checkout ?? 0) - before.retries,
    retriesExhausted: (txEvents.exhausted.checkout ?? 0) - before.exhausted,
    msOk: ms(ok.map((r) => r.ms)),
    ms409: ms(oos.map((r) => r.ms)),
    wallMs,
  };
}

/** The pass/fail of the race: exactly stockN orders, the rest 409, stock 0, numbering consecutive and gap-free. */
export function raceVerdict(r: RaceResult): string[] {
  const fails: string[] = [];
  if (r.ok !== r.stockBefore) fails.push(`${r.ok} orders, expected ${r.stockBefore}`);
  if (r.outOfStock !== r.workers - r.stockBefore) fails.push(`${r.outOfStock} × 409, expected ${r.workers - r.stockBefore}`);
  if (Object.keys(r.other).length) fails.push(`other outcomes ${JSON.stringify(r.other)}`);
  if (r.stockAfter !== 0) fails.push(`stock ${r.stockAfter}, expected 0`);
  if (r.orders !== r.ok || r.payments !== r.ok || r.idempotencyKeys !== r.ok) fails.push(`rows: ${r.orders} orders / ${r.payments} payments / ${r.idempotencyKeys} keys`);
  if (!r.consecutive || !r.unique || !r.gapFree) fails.push("numbering not consecutive / unique / gap-free");
  if (r.retriesExhausted) fails.push(`${r.retriesExhausted} transactions gave up after the last retry`);
  return fails;
}
