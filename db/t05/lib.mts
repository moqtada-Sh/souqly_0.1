// Shared by the T05 scripts (race, deadlock, isolation). Writes go to the DEMO store (id 201) only:
// snapshot first, restore + assertGapFree after (also when a run fails), and the kept order S201-00000001
// must be the same row with the same status before and after. Run from backend/ (npm run t05:*).
import fs from "node:fs";
import path from "node:path";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

// Before the backend modules load: quiet stdout, and a checkout pool with one connection per worker
// (50 = the most config.ts allows). The backend .env is read by config.ts; real env vars win over it.
process.env.LOG_STDOUT = "false";
process.env.DB_BATCH_POOL_SIZE = process.env.DB_BATCH_POOL_SIZE ?? "50";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const B = "../../backend";
export const { getPool, getBatchPool, closePool } = await import(`${B}/src/db/pool.js`);
export const { withTransaction } = await import(`${B}/src/db/tx.js`);
export const { addLogSink, logger } = await import(`${B}/src/lib/logger.js`);
export const { AppError } = await import(`${B}/src/lib/errors.js`);
const { trustedStoreId } = await import(`${B}/src/lib/tenant.js`);
export const { checkout } = await import(`${B}/src/modules/checkout/checkout.service.js`);
export const demo = await import(`${B}/scripts/lib/demo-writes.js`);
const { shardForRead } = await import(`${B}/src/db/shards.js`);

export type Isolation = "READ COMMITTED" | "REPEATABLE READ" | "SERIALIZABLE";
export const STORE = 201;
export const KEPT = "S201-00000001";

/** Never during the nightly backup (00:15–01:00 UTC): the project rule. */
export function guardWindow(): void {
  const d = new Date();
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (m >= 15 && m < 60) {
    console.error("00:15–01:00 UTC is the nightly backup window: not running. Try again after 01:00 UTC.");
    process.exit(2);
  }
}

// ---------- log capture: tx retries and outcomes, by label ----------
export interface TxEvents {
  retries: Record<string, number>;
  exhausted: Record<string, number>;
  deadlocks: Record<string, number>;
  /** 1205: waited longer than innodb_lock_wait_timeout (the checkout pool sets DB_TX_LOCK_WAIT_S = 5 s) */
  lockWaits: Record<string, number>;
}
export const txEvents: TxEvents = { retries: {}, exhausted: {}, deadlocks: {}, lockWaits: {} };
export function resetTxEvents(): void {
  txEvents.retries = {};
  txEvents.exhausted = {};
  txEvents.deadlocks = {};
  txEvents.lockWaits = {};
}
addLogSink(
  new Writable({
    write(chunk: Buffer, _e, cb) {
      for (const raw of chunk.toString("utf8").split("\n")) {
        if (!raw.trim()) continue;
        const l = JSON.parse(raw) as { event?: string; label?: string; errno?: number };
        const k = l.label ?? "?";
        if (l.event === "tx_retry") {
          txEvents.retries[k] = (txEvents.retries[k] ?? 0) + 1;
          if (l.errno === 1213) txEvents.deadlocks[k] = (txEvents.deadlocks[k] ?? 0) + 1;
          if (l.errno === 1205) txEvents.lockWaits[k] = (txEvents.lockWaits[k] ?? 0) + 1;
        }
        if (l.event === "tx_retries_exhausted") {
          txEvents.exhausted[k] = (txEvents.exhausted[k] ?? 0) + 1;
          if (l.errno === 1213) txEvents.deadlocks[k] = (txEvents.deadlocks[k] ?? 0) + 1;
        }
      }
      cb();
    },
  }),
  "warn",
);

// ---------- demo store facts ----------
type Row = Record<string, unknown>;
export async function q<T = Row>(sql: string, args: unknown[] = []): Promise<T[]> {
  // store 201's shard (X1; flag off: the primary pool as before)
  const [rows] = await (await demo.demoPool()).query(sql, args);
  return rows as T[];
}

export interface Shopper {
  userId: number;
  customerId: number;
}
export async function demoContext() {
  const [s] = await q<{ tenant_id: number }>("SELECT tenant_id FROM stores WHERE id = ?", [STORE]);
  const shoppers = (
    await q<{ id: number; customer_id: number }>(
      "SELECT id, customer_id FROM users WHERE store_id = ? AND role = 'customer' ORDER BY id",
      [STORE],
    )
  ).map((u) => ({ userId: Number(u.id), customerId: Number(u.customer_id) }));
  if (!s || shoppers.length === 0) throw new Error("demo store 201 or its shoppers missing");
  const products = Object.fromEntries(
    (await q<{ id: number; sku: string }>("SELECT id, sku FROM products WHERE store_id = ?", [STORE])).map((p) => [
      String(p.sku),
      Number(p.id),
    ]),
  ) as Record<string, number>;
  const shardId = await shardForRead(STORE);
  const t = { storeId: trustedStoreId(STORE), tenantId: Number(s.tenant_id), ...(shardId === undefined ? {} : { shardId }) };
  return { t, shoppers, products };
}

/** The one write outside the checkout itself: a demo product's stock (store 201), put back by restoreDemo. */
export async function setStock(productId: number, qty: number): Promise<void> {
  await (await demo.demoPool()).query("UPDATE products SET stock_qty = ? WHERE store_id = ? AND id = ?", [qty, STORE, productId]);
}
export async function stock(productId: number): Promise<number> {
  const [r] = await q<{ s: number }>("SELECT stock_qty AS s FROM products WHERE store_id = ? AND id = ?", [
    STORE,
    productId,
  ]);
  return Number(r?.s);
}

async function kept(): Promise<string> {
  const [r] = await q<{ id: number; status: string }>(
    "SELECT id, status FROM orders WHERE store_id = ? AND order_number = ?",
    [STORE, KEPT],
  );
  return r ? `${KEPT} id ${r.id} ${r.status}` : `${KEPT} missing`;
}

/** Live check now (gap-free numbering while the run's orders are still there), as a value for the table. */
export async function gapFreeNow(): Promise<boolean> {
  try {
    await demo.assertGapFree();
    return true;
  } catch {
    return false;
  }
}

/** Round trip to the database over the SSH tunnel: median of 7 `SELECT 1` on a warm connection. */
export async function rttMs(): Promise<number> {
  const c = await getPool().getConnection();
  try {
    await c.query("SELECT 1");
    const xs: number[] = [];
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now();
      await c.query("SELECT 1");
      xs.push(performance.now() - t0);
    }
    xs.sort((a, b) => a - b);
    return Math.round(xs[3]! * 10) / 10;
  } finally {
    c.release();
  }
}

/** Open `n` checkout-pool connections up front, so the workers start together instead of connecting one by one. */
export async function warmBatchPool(n: number): Promise<void> {
  const conns = await Promise.all(Array.from({ length: n }, () => getBatchPool().getConnection()));
  for (const c of conns) c.release();
}

/**
 * snapshot → fn → restore + assertGapFree (always, also on failure) → S201-00000001 unchanged.
 * Returns fn's value and the after-restore facts for the report.
 */
export async function onDemo<T>(fn: () => Promise<T>): Promise<{ value: T; restored: { gapFree: boolean; kept: string } }> {
  const keptBefore = await kept();
  if (!keptBefore.endsWith("fulfilled")) throw new Error(`expected ${KEPT} fulfilled, found: ${keptBefore}`);
  const snap = await demo.snapshotDemo();
  let value: T;
  try {
    value = await fn();
  } finally {
    await demo.restoreDemo(snap); // throws if the numbering is not gap-free afterwards
  }
  const keptAfter = await kept();
  if (keptAfter !== keptBefore) throw new Error(`${KEPT} changed: ${keptBefore} → ${keptAfter}`);
  const left = await demo.demoCounts(snap);
  if (Object.values(left).some((n) => Number(n) !== 0)) throw new Error(`rows left after restore: ${JSON.stringify(left)}`);
  return { value, restored: { gapFree: true, kept: keptAfter } };
}

// ---------- output ----------
export const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! * 10) / 10;
};
export function table(head: string[], rows: (string | number | boolean)[][]): string {
  const cells = [head, ...rows.map((r) => r.map(String))];
  const w = head.map((_, i) => Math.max(...cells.map((r) => r[i]!.length)));
  const line = (r: string[]) => `| ${r.map((c, i) => c.padEnd(w[i]!)).join(" | ")} |`;
  return [line(head), `|${w.map((n) => "-".repeat(n + 2)).join("|")}|`, ...rows.map((r) => line(r.map(String)))].join("\n");
}
export const TUNNEL_NOTE = (rtt: number) =>
  `The database is reached through an SSH tunnel (measured round trip ${rtt} ms, median of 7 \`SELECT 1\`). Every ` +
  "statement pays it, so a transaction holds its locks for several round trips: the race window and the latencies " +
  "are much larger than on a local database. Correctness does not depend on it: the same locks give the same result " +
  "at any speed, only the waiting is longer.";

export function save(name: string, md: string, json: unknown): string {
  const dir = path.join(ROOT, "evidence", "t05");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  fs.writeFileSync(path.join(dir, `${name}_${stamp}.md`), md);
  fs.writeFileSync(path.join(dir, `${name}_${stamp}.json`), `${JSON.stringify(json, null, 2)}\n`);
  return `evidence/t05/${name}_${stamp}.md`;
}
