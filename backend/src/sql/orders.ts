// Shopper statements (the customer's own orders and views, inside the token's store).
// Changes to the db/t01/queries.js text (mirrored there and in 02_workload_generate.sql):
//   - order_by_number: + customer_id = ? (phase 3: a customer sees only their own orders).
//   - order_history: ", id DESC" tie-breaker, so keyset pages are exact.
//   - order_items / order_payment: these tables have no store_id column, so the statements join the parent
//     order and filter o.store_id = ? (T03 rule 4: defence in depth even after the order was authorised).
import { H } from '../db/hint.js';

/** T01 order_by_number + customer_id */
export const ORDER_BY_NUMBER = `SELECT ${H} id, store_id, status, subtotal, shipping_fee, discount, total, created_at FROM orders WHERE store_id = ? AND customer_id = ? AND order_number = ?`;

/** T01 order_history + id tie-breaker */
export const ORDER_HISTORY = `SELECT ${H} id, order_number, status, total, created_at FROM orders WHERE store_id = ? AND customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 20`;
export const ORDER_HISTORY_AFTER = `SELECT ${H} id, order_number, status, total, created_at FROM orders WHERE store_id = ? AND customer_id = ? AND (created_at, id) < (SELECT created_at, id FROM orders WHERE store_id = ? AND customer_id = ? AND id = ?) ORDER BY created_at DESC, id DESC LIMIT 20`;

/** T01 order_items + parent order's store */
export const ORDER_ITEMS = `SELECT ${H} oi.product_id, p.title, oi.quantity, oi.unit_price, oi.line_total FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? AND o.store_id = ?`;

/** T01 order_payment + parent order's store */
export const ORDER_PAYMENT = `SELECT ${H} p.provider, p.status, p.amount, p.currency, p.created_at FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.order_id = ? AND o.store_id = ?`;

/** T01 recently_viewed (events has only its PK: a full scan, ~25-30 s until T02) */
export const RECENTLY_VIEWED = `SELECT ${H} product_id, MAX(occurred_at) AS last_seen FROM events WHERE store_id = ? AND customer_id = ? AND event_type = 'product_view' GROUP BY product_id ORDER BY last_seen DESC LIMIT 10`;

/** Titles and prices for a list of product ids of the same store. */
export const PRODUCTS_BY_IDS = `SELECT ${H} id, title, price, is_active FROM products WHERE store_id = ? AND id IN (?)`;
