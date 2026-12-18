// T02 candidates, in the order of evidence/t01/app_before_*/root_causes.md ("T02 order").
// One entry = one index = one migration file (db/schema/migrations/NNN_<key>.sql + .down.sql).
//
// queries : the T01 statements (names from db/t01/queries.js, same text as the app) the index is for
// args    : builds the argument sets once (phase "before"); "after" reuses the saved sets, so both phases run
//           the same statements with the same values
// write   : the write benchmark (tables whose writes pay for the new index), run inside a transaction that
//           is ROLLED BACK, on the demo store (201) only
// runs    : timed runs per argument set (median reported), after one cold run
const DAY = 24 * 3600 * 1000;
const minusDays = (ts, d) =>
  new Date(new Date(String(ts).slice(0, 19).replace(' ', 'T') + 'Z').getTime() - d * DAY)
    .toISOString().slice(0, 19).replace('T', ' ');

// Stores of three sizes: 1 = largest (≈ 719K orders), 12 ≈ 112K, plus the smallest store with > 1,000 orders.
// store_order_seq.next_seq = the store's order count + 1 (migration 002), so no scan of orders is needed.
async function threeStores(q) {
  const [small] = await q(
    'SELECT store_id FROM store_order_seq WHERE store_id <> 201 AND next_seq > 1000 ORDER BY next_seq LIMIT 1');
  return [1, 12, Number(small.store_id)];
}
// The dashboards' "now": the store's newest order time (same as the app's merchant.STORE_ANCHOR).
async function anchor(q, storeId) {
  const [r] = await q('SELECT MAX(created_at) AS created_at FROM orders WHERE store_id = ?', [storeId]);
  return String(r.created_at);
}
async function dashArgs(q, days) {
  const out = [];
  for (const s of await threeStores(q)) out.push([s, minusDays(await anchor(q, s), days)]);
  return out;
}

const ORDERS_WRITE = {
  table: 'orders',
  ops: ['insert_order', 'update_order_status', 'update_order_total'],
};

module.exports = [
  {
    key: 'orders_store_created',
    table: 'orders',
    index: 'idx_orders_store_created',
    ddl: 'ALTER TABLE orders ADD INDEX idx_orders_store_created (store_id, created_at, status, total), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'ranks 3–6 (merchant dashboard): range on created_at inside the store; status + total make kpis/daily covering',
    queries: ['dash_kpis', 'dash_daily_sales', 'dash_payment_mix', 'dash_top_products'],
    args: (q) => dashArgs(q, 30),
    write: ORDERS_WRITE,
  },
  {
    key: 'events_store_customer',
    table: 'events',
    index: 'idx_events_store_customer',
    ddl: 'ALTER TABLE events ADD INDEX idx_events_store_customer (store_id, customer_id, event_type, occurred_at, product_id), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'rank 1 (recently viewed): three equalities, then covering',
    queries: ['recently_viewed'],
    runs: 3,
    // the T01-final sample + one customer of store 1 with product views (found by primary-key probes)
    args: async (q) => {
      const out = [[10, 585450]];
      const [lo] = await q('SELECT MIN(id) AS lo, MAX(id) AS hi FROM events');
      for (let i = 0; i < 50 && out.length < 2; i++) {
        const id = Number(lo.lo) + Math.floor(Math.random() * (Number(lo.hi) - Number(lo.lo)));
        const [r] = await q(
          "SELECT store_id, customer_id FROM events WHERE id >= ? AND store_id = 1 AND customer_id IS NOT NULL AND event_type = 'product_view' ORDER BY id LIMIT 1",
          [id]);
        if (r) out.push([Number(r.store_id), Number(r.customer_id)]);
      }
      return out;
    },
    write: { table: 'events', ops: ['insert_event'] },
  },
  {
    key: 'events_store_occurred',
    table: 'events',
    index: 'idx_events_store_occurred',
    ddl: 'ALTER TABLE events ADD INDEX idx_events_store_occurred (store_id, occurred_at, event_type), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'rank 2 (funnel): range on occurred_at inside the store, covering',
    queries: ['dash_funnel'],
    runs: 3,
    args: async (q) => (await dashArgs(q, 7)).slice(0, 2),
    write: { table: 'events', ops: ['insert_event'] },
  },
  {
    key: 'orders_store_status_created',
    table: 'orders',
    index: 'idx_orders_store_status_created',
    ddl: 'ALTER TABLE orders ADD INDEX idx_orders_store_status_created (store_id, status, created_at), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'rank 7 (merchant orders by status): equalities, then the sort column; no filesort',
    queries: ['merchant_orders_by_status'],
    args: async (q) => (await threeStores(q)).map((s) => [s, 'paid']),
    write: ORDERS_WRITE,
  },
  {
    key: 'orders_created',
    table: 'orders',
    index: 'idx_orders_created',
    ddl: 'ALTER TABLE orders ADD INDEX idx_orders_created (created_at, total), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'rank 8 (admin daily GMV, all tenants): date range, covering',
    queries: ['admin_daily_gmv'],
    args: async () => [['2026-08-13 00:00:00']],
    write: ORDERS_WRITE,
  },
  {
    key: 'order_items_covering',
    table: 'order_items',
    index: 'idx_items_order_product',
    ddl: 'ALTER TABLE order_items ADD INDEX idx_items_order_product (order_id, product_id, quantity, line_total), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'rank 3, second half: items of each order read from the index only',
    queries: ['dash_top_products'],
    args: (q) => dashArgs(q, 30),
    write: { table: 'order_items', ops: ['insert_order_item'] },
  },
  {
    key: 'customers_store_created',
    table: 'customers',
    index: 'idx_customers_store_created',
    ddl: 'ALTER TABLE customers ADD INDEX idx_customers_store_created (store_id, created_at), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'rank 10 (merchant customers): newest 50 read in index order, no filesort',
    queries: ['merchant_customers'],
    args: async (q) => (await threeStores(q)).map((s) => [s]),
    write: { table: 'customers', ops: ['insert_customer'] },
  },
  // ---- after the seven: integrity key and redundant indexes (18 Dec) ----
  {
    key: 'orders_store_number',
    table: 'orders',
    index: 'uq_orders_store_number',
    ddl: 'ALTER TABLE orders ADD UNIQUE INDEX uq_orders_store_number (store_id, order_number), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'integrity: an order number is unique inside its store (T03 rule 2); duplicate check 18 Dec = 0',
    queries: ['order_by_number'],
    // three real orders found by primary-key probes (store, customer, number)
    args: async (q) => {
      const [r] = await q('SELECT MIN(id) AS lo, MAX(id) AS hi FROM orders');
      const out = [];
      for (const f of [0.1, 0.5, 0.9]) {
        const id = Math.floor(Number(r.lo) + f * (Number(r.hi) - Number(r.lo)));
        const [o] = await q('SELECT store_id, customer_id, order_number FROM orders WHERE id >= ? ORDER BY id LIMIT 1', [id]);
        out.push([Number(o.store_id), Number(o.customer_id), String(o.order_number)]);
      }
      return out;
    },
    write: ORDERS_WRITE,
  },
  {
    key: 'orders_store_newest',
    table: 'orders',
    index: 'idx_orders_store_newest',
    ddl: 'ALTER TABLE orders DROP INDEX fk_orders_store, ADD INDEX idx_orders_store_newest (store_id, created_at), ALGORITHM=INPLACE, LOCK=NONE',
    why: 'replace fk_orders_store (store_id): the FK stays covered, and GET /merchant/orders without status gets (store_id, created_at, id) order for ORDER BY created_at DESC, id DESC',
    queries: [{
      name: 'merchant.MERCHANT_ORDERS',
      sql: 'SELECT /*+ MAX_EXECUTION_TIME(120000) */ id, order_number, customer_id, status, total, created_at FROM orders WHERE store_id = ? ORDER BY created_at DESC, id DESC LIMIT 50',
    }],
    runs: 3,
    args: async (q) => (await threeStores(q)).map((s) => [s]),
    write: ORDERS_WRITE,
  },
  {
    key: 'drop_fk_items_order',
    table: 'order_items',
    index: 'fk_items_order',
    drop: true,
    ddl: 'ALTER TABLE order_items DROP INDEX fk_items_order, ALGORITHM=INPLACE, LOCK=NONE',
    why: 'redundant: idx_items_order_product starts with order_id, so it keeps serving the FK and becomes the only order_id index (covering for top products)',
    queries: ['dash_top_products'],
    args: (q) => dashArgs(q, 30),
    write: { table: 'order_items', ops: ['insert_order_item'] },
  },
  {
    key: 'revert_items_covering',
    table: 'order_items',
    index: 'idx_items_order_product',
    drop: true,
    ddl: 'ALTER TABLE order_items ADD INDEX fk_items_order (order_id); ALTER TABLE order_items DROP INDEX idx_items_order_product',
    why: 'negative result of 009 + 013: revert order_items to its T01 indexes (fk_items_order, fk_items_product)',
    queries: ['dash_top_products'],
    args: (q) => dashArgs(q, 30),
    write: { table: 'order_items', ops: ['insert_order_item'] },
  },
  // products FULLTEXT (rank 9) needs the statement rewritten to MATCH … AGAINST (D3): added when that rewrite
  // is ready. UNIQUE orders (store_id, order_number) is an integrity key: added after a duplicate check.
];
module.exports.minusDays = minusDays;
