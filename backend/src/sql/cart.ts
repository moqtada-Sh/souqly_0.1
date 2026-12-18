// Cart statements. The cart itself lives in Redis (modules/cart/cart.store.ts); the database is read for
// product facts and written only for the add/remove events (single-row inserts).
import { H } from '../db/hint.js';

/** Product exists in the token's store (+ the customer's country for the event row), one round trip. */
export const CART_PRODUCT_CHECK = `SELECT ${H} p.id, p.is_active, c.country_code FROM products p JOIN customers c ON c.id = ? AND c.store_id = ? WHERE p.store_id = ? AND p.id = ?`;

/** Current facts of the products in a cart (price and stock are re-checked under lock at checkout). */
export const CART_PRODUCTS = `SELECT ${H} id, sku, title, price, stock_qty, is_active FROM products WHERE store_id = ? AND id IN (?)`;

/** add_to_cart / remove_from_cart event (events is append-only; PK insert). */
export const INSERT_CART_EVENT = `INSERT INTO events (tenant_id, store_id, customer_id, session_id, event_type, product_id, device, country_code, properties, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`;
