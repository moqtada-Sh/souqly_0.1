// Test/measurement hygiene for writes on the DEMO store only (id 201, the project rule: tests and writes go
// to the demo store). snapshotDemo() before, restoreDemo() after: removes exactly the rows created since the
// snapshot in store 201 (children before parents, FK order) and puts stock and the order sequence back.
// Every statement is bounded by a primary-key range (id > snapshot) and store_id = 201.
import type { RowDataPacket } from 'mysql2/promise';
import type { Pool } from 'mysql2/promise';
import { config } from '../../src/config.js';
import { poolForStore } from '../../src/db/shards.js';

export const DEMO_STORE_ID = 201;

/**
 * X1: the demo store's shard (the directory decides; flag off: the primary pool, exactly as before). Every helper
 * below reads and writes there, so a snapshot, restore and gap check always see the copy that serves the store.
 */
export const demoPool = (): Promise<Pool> => poolForStore(DEMO_STORE_ID);

/** Flag on: restore writes only where the fence says the store is served (never the frozen copy of a move). */
async function assertDemoServedHere(pool: Pool): Promise<void> {
  if (!config.SHARDING_ENABLED) return;
  const [r] = await pool.query<RowDataPacket[]>('SELECT state FROM store_shard_state WHERE store_id = ?', [
    DEMO_STORE_ID,
  ]);
  if (r[0]?.state !== 'active') {
    throw new Error(`demo store fence is ${String(r[0]?.state ?? 'absent')} on its shard: not restoring`);
  }
}

export interface DemoSnapshot {
  maxOrderId: number;
  maxEventId: number;
  maxProductId: number;
  nextSeq: number;
  stock: Map<number, number>;
  /** price, title, category, is_active of every demo product (merchant edits are put back) */
  products: Map<number, { price: string; title: string; category: string; is_active: number }>;
}

type Row = RowDataPacket & Record<string, number>;

export async function snapshotDemo(): Promise<DemoSnapshot> {
  const pool = await demoPool();
  const [[o], [e], [mp], [s], [p]] = await Promise.all([
    pool.query<Row[]>('SELECT COALESCE(MAX(id), 0) AS m FROM orders'),
    pool.query<Row[]>('SELECT COALESCE(MAX(id), 0) AS m FROM events'),
    pool.query<Row[]>('SELECT COALESCE(MAX(id), 0) AS m FROM products'),
    pool.query<Row[]>('SELECT next_seq AS m FROM store_order_seq WHERE store_id = ?', [DEMO_STORE_ID]),
    pool.query<RowDataPacket[]>(
      'SELECT id, stock_qty, price, title, category, is_active FROM products WHERE store_id = ?',
      [DEMO_STORE_ID],
    ),
  ]);
  return {
    maxOrderId: Number(o[0]?.m),
    maxEventId: Number(e[0]?.m),
    maxProductId: Number(mp[0]?.m),
    nextSeq: Number(s[0]?.m),
    stock: new Map(p.map((r) => [Number(r.id), Number(r.stock_qty)])),
    products: new Map(
      p.map((r) => [
        Number(r.id),
        {
          price: String(r.price),
          title: String(r.title),
          category: String(r.category),
          is_active: Number(r.is_active),
        },
      ]),
    ),
  };
}

/** Rows written since the snapshot, for assertions and the T04 demo printout. */
export async function demoCounts(s: DemoSnapshot): Promise<Record<string, number>> {
  const pool = await demoPool();
  const one = async (sql: string, args: unknown[]) => {
    const [r] = await pool.query<Row[]>(sql, args);
    return Number(r[0]?.n);
  };
  const id = DEMO_STORE_ID;
  const [orders, items, payments, events, keys] = await Promise.all([
    one('SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND id > ?', [id, s.maxOrderId]),
    one(
      'SELECT COUNT(*) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.store_id = ? AND o.id > ?',
      [id, s.maxOrderId],
    ),
    one(
      'SELECT COUNT(*) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.store_id = ? AND o.id > ?',
      [id, s.maxOrderId],
    ),
    one('SELECT COUNT(*) AS n FROM events WHERE id > ? AND store_id = ?', [s.maxEventId, id]),
    one('SELECT COUNT(*) AS n FROM idempotency_keys WHERE store_id = ? AND order_id > ?', [id, s.maxOrderId]),
  ]);
  return { orders, order_items: items, payments, events, idempotency_keys: keys };
}

export async function stockOf(productId: number): Promise<number> {
  const [r] = await (
    await demoPool()
  ).query<Row[]>('SELECT stock_qty FROM products WHERE store_id = ? AND id = ?', [DEMO_STORE_ID, productId]);
  return Number(r[0]?.stock_qty);
}

export async function restoreDemo(s: DemoSnapshot): Promise<void> {
  const pool = await demoPool();
  await assertDemoServedHere(pool);
  const id = DEMO_STORE_ID;
  const after = s.maxOrderId;
  await pool.query('DELETE FROM idempotency_keys WHERE store_id = ? AND order_id > ?', [id, after]);
  await pool.query(
    'DELETE p FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.store_id = ? AND o.id > ?',
    [id, after],
  );
  await pool.query(
    'DELETE oi FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.store_id = ? AND o.id > ?',
    [id, after],
  );
  await pool.query('DELETE FROM events WHERE id > ? AND store_id = ?', [s.maxEventId, id]);
  await pool.query('DELETE FROM orders WHERE store_id = ? AND id > ?', [id, after]);
  await pool.query('DELETE FROM products WHERE store_id = ? AND id > ?', [id, s.maxProductId]);
  for (const [pid, qty] of s.stock) {
    const p = s.products.get(pid);
    await pool.query(
      'UPDATE products SET stock_qty = ?, price = ?, title = ?, category = ?, is_active = ? WHERE store_id = ? AND id = ?',
      [qty, p?.price, p?.title, p?.category, p?.is_active, id, pid],
    );
  }
  // Numbers stay gap-free (T04): the rows numbered since the snapshot are gone, so the sequence goes back to the
  // snapshot value and the next order reuses the first removed number. Only rows with id > snapshot are removed,
  // so an order kept on purpose before the snapshot (the demo order) stays, with its number.
  await pool.query('UPDATE store_order_seq SET next_seq = ? WHERE store_id = ?', [s.nextSeq, id]);
  await assertGapFree();
}

/**
 * Store 201's numbers are 1..n with next_seq = n + 1 (an order takes next_seq and stores next_seq + 1).
 * Throws if not: e.g. an order of another process written after the snapshot that restoreDemo removed would
 * not show here, but a sequence reset below a surviving number would (the next checkout would hit the
 * UNIQUE (store_id, order_number) of migration 011).
 */
export async function assertGapFree(): Promise<void> {
  const [r] = await (
    await demoPool()
  ).query<Row[]>(
    "SELECT COUNT(*) AS n, COALESCE(MAX(CAST(SUBSTRING_INDEX(o.order_number, '-', -1) AS UNSIGNED)), 0) AS mx, MIN(s.next_seq) AS next_seq FROM store_order_seq s LEFT JOIN orders o ON o.store_id = s.store_id WHERE s.store_id = ?",
    [DEMO_STORE_ID],
  );
  const n = Number(r[0]?.n);
  const mx = Number(r[0]?.mx);
  const next = Number(r[0]?.next_seq);
  if (n !== mx || next !== n + 1) {
    throw new Error(`demo store numbering not gap-free: ${n} orders, highest number ${mx}, next_seq ${next}`);
  }
}
