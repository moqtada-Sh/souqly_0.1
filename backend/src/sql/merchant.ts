// Merchant statements (own store only). Every one binds store_id from req.tenant (the token).
// Statements named after db/t01/queries.js keep its exact text (tests/t01-parity.test.ts). Phase 6 adds an
// ", id DESC" tie-breaker to merchant_orders_by_status and merchant_customers (stable keyset pages), mirrored
// in queries.js and 02_workload_generate.sql.
import { H } from '../db/hint.js';

const PRODUCT_COLS = 'id, sku, title, category, price, stock_qty, is_active, created_at';

// ---------------- products ----------------
export const MERCHANT_PRODUCT_BY_ID = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE id = ? AND store_id = ?`;
export const MERCHANT_PRODUCTS = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? ORDER BY id DESC LIMIT 50`;
export const MERCHANT_PRODUCTS_AFTER = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND id < ? ORDER BY id DESC LIMIT 50`;
export const MERCHANT_PRODUCTS_SEARCH = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND (title LIKE ? OR sku LIKE ?) ORDER BY title, id LIMIT 50`;

/** T01 dash_low_stock (also GET /merchant/products?low=1) */
export const DASH_LOW_STOCK = `SELECT ${H} id, sku, title, stock_qty FROM products WHERE store_id = ? AND is_active = 1 AND stock_qty < 10 ORDER BY stock_qty LIMIT 50`;

/** UNIQUE (store_id, sku): a duplicate SKU in the store fails with 1062 → 409 SKU_TAKEN. */
export const MERCHANT_INSERT_PRODUCT = `INSERT INTO products (tenant_id, store_id, sku, title, category, price, stock_qty, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`;

/**
 * Partial update: a NULL parameter keeps the column. 0 matched rows ⇒ not this store's product ⇒ 404
 * (mysql2 reports matched rows, so an update that changes nothing still counts).
 */
export const MERCHANT_UPDATE_PRODUCT = `UPDATE products SET title = COALESCE(?, title), category = COALESCE(?, category), price = COALESCE(?, price), is_active = COALESCE(?, is_active) WHERE id = ? AND store_id = ?`;

/** Atomic stock change in ONE statement: no read-then-write, never below zero (stock_qty is a signed INT). */
export const MERCHANT_ADJUST_STOCK = `UPDATE products SET stock_qty = stock_qty + ? WHERE id = ? AND store_id = ? AND stock_qty + ? >= 0`;

// ---------------- orders ----------------
export const MERCHANT_ORDER_BY_ID = `SELECT ${H} id, order_number, customer_id, status, channel, currency, subtotal, shipping_fee, discount, total, item_count, shipping_city, shipping_country, created_at, updated_at FROM orders WHERE id = ? AND store_id = ?`;

const ORDER_LIST_COLS = 'id, order_number, customer_id, status, total, created_at';
/** T01 merchant_orders_by_status + id tie-breaker */
export const MERCHANT_ORDERS_BY_STATUS = `SELECT ${H} ${ORDER_LIST_COLS} FROM orders WHERE store_id = ? AND status = ? ORDER BY created_at DESC, id DESC LIMIT 50`;
export const MERCHANT_ORDERS_BY_STATUS_AFTER = `SELECT ${H} ${ORDER_LIST_COLS} FROM orders WHERE store_id = ? AND status = ? AND (created_at, id) < (SELECT created_at, id FROM orders WHERE store_id = ? AND id = ?) ORDER BY created_at DESC, id DESC LIMIT 50`;
/** All statuses (slow on big stores until T02: fk_orders_store has no created_at). */
export const MERCHANT_ORDERS = `SELECT ${H} ${ORDER_LIST_COLS} FROM orders WHERE store_id = ? ORDER BY created_at DESC, id DESC LIMIT 50`;
export const MERCHANT_ORDERS_AFTER = `SELECT ${H} ${ORDER_LIST_COLS} FROM orders WHERE store_id = ? AND (created_at, id) < (SELECT created_at, id FROM orders WHERE store_id = ? AND id = ?) ORDER BY created_at DESC, id DESC LIMIT 50`;

// ---- order status transaction (docs/transactions.md §4), on the checkout pool ----
export const LOCK_ORDER = `SELECT ${H} id, status FROM orders WHERE id = ? AND store_id = ? FOR UPDATE`;
/** order_items has no store_id: joined to its order, which is filtered on the store. */
export const ORDER_LINES = `SELECT ${H} oi.product_id, oi.quantity FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.order_id = ? AND o.store_id = ?`;
export const SET_ORDER_STATUS = `UPDATE orders SET status = ?, updated_at = UTC_TIMESTAMP() WHERE id = ? AND store_id = ?`;
export const RESTOCK = `UPDATE products p JOIN JSON_TABLE(?, '$[*]' COLUMNS (p BIGINT UNSIGNED PATH '$.p', q INT PATH '$.q')) AS j ON j.p = p.id SET p.stock_qty = p.stock_qty + j.q WHERE p.store_id = ?`;
export const REFUND_PAYMENTS = `UPDATE payments p JOIN orders o ON o.id = p.order_id SET p.status = 'refunded' WHERE p.order_id = ? AND o.store_id = ? AND p.status <> 'failed'`;

// ---------------- dashboard (T01 statements) ----------------
/**
 * "Now" of a store's data: its newest order time (NULL without orders). Answered from the end of
 * idx_orders_store_created (store_id, created_at, …) without reading a row (T02); it no longer needs
 * fk_orders_store, and newest-by-time is what the dashboard window means.
 */
export const STORE_ANCHOR = `SELECT ${H} MAX(created_at) AS created_at FROM orders WHERE store_id = ?`;
export const DASH_KPIS = `SELECT ${H} COUNT(*) AS orders, SUM(total) AS revenue, AVG(total) AS aov FROM orders WHERE store_id = ? AND created_at >= ? AND status NOT IN ('cancelled', 'refunded')`;
export const DASH_DAILY_SALES = `SELECT ${H} DATE(created_at) AS d, COUNT(*) AS orders, SUM(total) AS revenue FROM orders WHERE store_id = ? AND created_at >= ? GROUP BY d ORDER BY d`;
export const DASH_TOP_PRODUCTS = `SELECT ${H} oi.product_id, p.title, SUM(oi.quantity) AS units, SUM(oi.line_total) AS revenue FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id WHERE o.store_id = ? AND o.created_at >= ? GROUP BY oi.product_id, p.title ORDER BY revenue DESC LIMIT 10`;
export const DASH_PAYMENT_MIX = `SELECT ${H} p.provider, p.status, COUNT(*) AS n, SUM(p.amount) AS amount FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.store_id = ? AND o.created_at >= ? GROUP BY p.provider, p.status`;
/**
 * Dashboard "Active customers" card (F3, not part of the T01 workload): distinct buyers of the window's orders,
 * same predicates as DASH_KPIS. Range on idx_orders_store_newest (store_id, created_at, …).
 */
export const DASH_ACTIVE_CUSTOMERS = `SELECT ${H} COUNT(DISTINCT customer_id) AS customers FROM orders WHERE store_id = ? AND created_at >= ? AND status NOT IN ('cancelled', 'refunded')`;
/** T01 dash_funnel: full scan of events (~21 s) until T02, so it has its own endpoint. */
export const DASH_FUNNEL = `SELECT ${H} event_type, COUNT(*) AS n FROM events WHERE store_id = ? AND occurred_at >= ? GROUP BY event_type`;

// ---------------- customers ----------------
const CUSTOMER_COLS = 'id, email, first_name, last_name, city, created_at';
/** T01 merchant_customers + id tie-breaker */
export const MERCHANT_CUSTOMERS = `SELECT ${H} ${CUSTOMER_COLS} FROM customers WHERE store_id = ? ORDER BY created_at DESC, id DESC LIMIT 50`;
export const MERCHANT_CUSTOMERS_AFTER = `SELECT ${H} ${CUSTOMER_COLS} FROM customers WHERE store_id = ? AND (created_at, id) < (SELECT created_at, id FROM customers WHERE store_id = ? AND id = ?) ORDER BY created_at DESC, id DESC LIMIT 50`;
