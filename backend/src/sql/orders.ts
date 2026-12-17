// Shopper order statements. Shape of db/t01/queries.js "order_by_number", plus customer_id = ?:
// inside one store a customer may only see their own orders.
import { H } from '../db/hint.js';

export const ORDER_BY_NUMBER = `SELECT ${H} id, store_id, status, subtotal, shipping_fee, discount, total, created_at FROM orders WHERE store_id = ? AND customer_id = ? AND order_number = ?`;
