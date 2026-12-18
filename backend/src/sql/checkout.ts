// Checkout: the T04 transaction (docs/transactions.md). READ COMMITTED, run on the checkout pool
// (db/pool.ts getBatchPool), which takes several statements per round trip. The service sends:
//   round trip 1  SET TRANSACTION ISOLATION LEVEL READ COMMITTED; START TRANSACTION      (db/tx.ts)
//   round trip 2  IDEMPOTENCY_LOOKUP; STORE_CURRENCY; LOCK_PRODUCTS
//   round trip 3  NEXT_ORDER_SEQ; INSERT_ORDER; REMEMBER_ORDER_ID; INSERT_ORDER_ITEMS; DECREMENT_STOCK;
//                 INSERT_ORDER_EVENT; NEW_ORDER
//   (simulated payment authorisation)
//   round trip 4  INSERT_PAYMENT; INSERT_IDEMPOTENCY
//   round trip 5  COMMIT
// Every value is a `?` placeholder. Lines travel as ONE JSON parameter read with JSON_TABLE, so the
// statement text never depends on the number of lines.
import { H } from '../db/hint.js';

/** Plain read: a committed key returns its order (replay); a concurrent twin is caught by the PK (1062). */
export const IDEMPOTENCY_LOOKUP = `SELECT ${H} user_id, request_hash, order_id FROM idempotency_keys WHERE store_id = ? AND idem_key = ?`;

/** The order's currency is the store's. */
export const STORE_CURRENCY = `SELECT ${H} currency FROM stores WHERE id = ?`;

/**
 * Locks the cart's products in ASCENDING id order: FORCE INDEX (PRIMARY) makes InnoDB walk the primary key
 * through the IN list in order, so two checkouts that share products always lock them in the same order and
 * cannot deadlock on each other (T05). The store predicate keeps another store's product out (not found → 409).
 */
export const LOCK_PRODUCTS = `SELECT ${H} id, title, price, stock_qty, is_active FROM products FORCE INDEX (PRIMARY) WHERE id IN (?) AND store_id = ? ORDER BY id FOR UPDATE`;

/** Per-store order number: the row lock on store_order_seq serialises numbering inside one store only. */
export const NEXT_ORDER_SEQ = `UPDATE store_order_seq SET next_seq = LAST_INSERT_ID(next_seq + 1) WHERE store_id = ?`;

/** order_number = <S + store, e.g. S201> - <sequence taken by NEXT_ORDER_SEQ, 8 digits>. */
export const INSERT_ORDER = `INSERT INTO orders (tenant_id, store_id, customer_id, order_number, status, channel, currency, subtotal, shipping_fee, discount, total, item_count, shipping_city, shipping_country, created_at, updated_at) VALUES (?, ?, ?, CONCAT(?, '-', LPAD(LAST_INSERT_ID() - 1, 8, '0')), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`;

export const REMEMBER_ORDER_ID = `SET @souqly_order_id = LAST_INSERT_ID()`;

/** order_items has no store_id column: its rows hang off the order inserted just above (store_id = ?). */
export const INSERT_ORDER_ITEMS = `INSERT INTO order_items (tenant_id, order_id, product_id, quantity, unit_price, line_total) SELECT ?, @souqly_order_id, j.p, j.q, j.u, j.t FROM JSON_TABLE(?, '$[*]' COLUMNS (p BIGINT UNSIGNED PATH '$.p', q SMALLINT UNSIGNED PATH '$.q', u DECIMAL(10,2) PATH '$.u', t DECIMAL(12,2) PATH '$.t')) AS j`;

/** Rows are already locked and checked; `stock_qty >= j.q` is the last guard (stock_qty is a signed INT). */
export const DECREMENT_STOCK = `UPDATE products p JOIN JSON_TABLE(?, '$[*]' COLUMNS (p BIGINT UNSIGNED PATH '$.p', q INT PATH '$.q')) AS j ON j.p = p.id SET p.stock_qty = p.stock_qty - j.q WHERE p.store_id = ? AND p.stock_qty >= j.q`;

export const INSERT_ORDER_EVENT = `INSERT INTO events (tenant_id, store_id, customer_id, session_id, event_type, product_id, order_id, device, country_code, properties, occurred_at) VALUES (?, ?, ?, ?, 'order_placed', NULL, @souqly_order_id, ?, ?, ?, UTC_TIMESTAMP(3))`;

export const NEW_ORDER = `SELECT ${H} id, order_number, created_at FROM orders WHERE id = @souqly_order_id AND store_id = ?`;

/** payments has no store_id column: the order (same transaction) carries it. */
export const INSERT_PAYMENT = `INSERT INTO payments (tenant_id, order_id, provider, status, amount, currency, provider_ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`;

/** PRIMARY KEY (store_id, idem_key): a second checkout with the same key fails here with 1062 → replay. */
export const INSERT_IDEMPOTENCY = `INSERT INTO idempotency_keys (store_id, idem_key, user_id, request_hash, order_id) VALUES (?, ?, ?, ?, ?)`;

/** Replay: the stored order, in the token's store. Items and payments use sql/orders.ts. */
export const ORDER_BY_ID = `SELECT ${H} id, order_number, store_id, status, currency, subtotal, shipping_fee, discount, total, item_count, created_at FROM orders WHERE store_id = ? AND id = ?`;
