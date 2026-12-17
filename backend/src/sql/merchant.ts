// Merchant statements (own store only). Every one binds store_id from req.tenant (the token).
import { H } from '../db/hint.js';

export const MERCHANT_PRODUCT_BY_ID = `SELECT ${H} id, sku, title, category, price, stock_qty, is_active, created_at FROM products WHERE id = ? AND store_id = ?`;

/** 0 affected rows ⇒ not this store's product ⇒ 404 (mysql2 reports matched rows, so an unchanged price still counts). */
export const MERCHANT_PRODUCT_SET_PRICE = `UPDATE products SET price = ? WHERE id = ? AND store_id = ?`;

export const MERCHANT_ORDER_BY_ID = `SELECT ${H} id, order_number, customer_id, status, channel, currency, subtotal, shipping_fee, discount, total, item_count, created_at, updated_at FROM orders WHERE id = ? AND store_id = ?`;
