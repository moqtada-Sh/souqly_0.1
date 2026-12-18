// Test/measurement hygiene for writes on the DEMO store only (id 201, the project rule: tests and writes go
// to the demo store). snapshotDemo() before, restoreDemo() after: removes exactly the rows created since the
// snapshot in store 201 (children before parents, FK order) and puts stock and the order sequence back.
// Every statement is bounded by a primary-key range (id > snapshot) and store_id = 201.
import type { RowDataPacket } from 'mysql2/promise';
import { getPool } from '../../src/db/pool.js';

export const DEMO_STORE_ID = 201;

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
  const pool = getPool();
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
  const pool = getPool();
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
  const [r] = await getPool().query<Row[]>('SELECT stock_qty FROM products WHERE store_id = ? AND id = ?', [
    DEMO_STORE_ID,
    productId,
  ]);
  return Number(r[0]?.stock_qty);
}

export async function restoreDemo(s: DemoSnapshot): Promise<void> {
  const pool = getPool();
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
  await pool.query('UPDATE store_order_seq SET next_seq = ? WHERE store_id = ?', [s.nextSeq, id]);
}
