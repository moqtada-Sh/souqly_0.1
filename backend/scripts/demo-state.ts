// Read-only state of the demo store (201) for the checkout evidence: order count, order-number range and the
// numbering sequence (gap-free check), payments by status, stock of the demo products. Every statement carries
// store_id = 201 and is bounded by the store's own rows (a handful).
//   npx tsx scripts/demo-state.ts                 → prints JSON
//   npx tsx scripts/demo-state.ts <eventId>       → also the store's events with id > eventId, by type
import type { RowDataPacket } from 'mysql2/promise';

process.env.LOG_STDOUT = 'false'; // stdout carries only the JSON
const { closePool, getPool } = await import('../src/db/pool.js');
const { DEMO_STORE_ID } = await import('./lib/demo-writes.js');

async function demoState(sinceEventId?: number) {
  const pool = getPool();
  const q = async <T>(sql: string) => (await pool.query<RowDataPacket[]>(sql, [DEMO_STORE_ID]))[0] as T[];
  const [orders] = await q<{ n: number; numbers: string | null; statuses: string | null }>(
    "SELECT COUNT(*) AS n, GROUP_CONCAT(order_number ORDER BY id SEPARATOR ',') AS numbers, GROUP_CONCAT(status ORDER BY id SEPARATOR ',') AS statuses FROM orders WHERE store_id = ?",
  );
  const [seq] = await q<{ next_seq: number }>('SELECT next_seq FROM store_order_seq WHERE store_id = ?');
  const payments = await q<{ status: string; n: number }>(
    'SELECT p.status, COUNT(*) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.store_id = ? GROUP BY p.status ORDER BY p.status',
  );
  const stock = await q<{ id: number; sku: string; stock_qty: number; price: string; is_active: number }>(
    'SELECT id, sku, stock_qty, price, is_active FROM products WHERE store_id = ? ORDER BY id',
  );
  const [maxEvent] = (await pool.query<RowDataPacket[]>('SELECT COALESCE(MAX(id), 0) AS m FROM events'))[0] as { m: number }[];
  // events of the store written after a given id (PK range, then store_id): what a run added
  const eventsSince =
    sinceEventId === undefined
      ? undefined
      : Object.fromEntries(
          (
            (
              await pool.query<RowDataPacket[]>(
                'SELECT event_type, COUNT(*) AS n FROM events WHERE id > ? AND store_id = ? GROUP BY event_type ORDER BY event_type',
                [sinceEventId, DEMO_STORE_ID],
              )
            )[0] as { event_type: string; n: number }[]
          ).map((e) => [e.event_type, Number(e.n)]),
        );
  const numbers = orders?.numbers ? orders.numbers.split(',') : [];
  const seqs = numbers.map((n) => Number(/(\d+)$/.exec(n)?.[1])).sort((a, b) => a - b);
  // an order takes next_seq and stores next_seq + 1: numbers 1..n, next_seq = n + 1
  const gapFree = seqs.every((s, i) => s === i + 1) && Number(seq?.next_seq) === seqs.length + 1;
  return {
    orders: Number(orders?.n ?? 0),
    orderNumbers: numbers,
    orderStatus: Object.fromEntries(numbers.map((n, i) => [n, orders?.statuses?.split(',')[i] ?? null])),
    nextSeq: Number(seq?.next_seq),
    gapFree,
    payments: Object.fromEntries(payments.map((p) => [p.status, Number(p.n)])),
    stock: Object.fromEntries(stock.map((s) => [s.sku, Number(s.stock_qty)])),
    products: stock.length,
    catalog: Object.fromEntries(stock.map((s) => [s.sku, { price: String(s.price), active: Number(s.is_active) === 1 }])),
    maxEventId: Number(maxEvent?.m),
    ...(eventsSince ? { eventsSince } : {}),
  };
}

const since = process.argv[2] ? Number(process.argv[2]) : undefined;
process.stdout.write(`${JSON.stringify(await demoState(since), null, 2)}\n`);
await closePool();
