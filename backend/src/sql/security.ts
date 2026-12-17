// Lookups used ONLY to write the tenant_violation_attempt log line after a request was already refused
// with 404. They never feed a response. PK lookups (cheap); allow-listed in the tenant guard test.
import { H } from '../db/hint.js';

export const PRODUCT_OWNER = `SELECT ${H} store_id FROM products WHERE id = ?`;
export const ORDER_OWNER = `SELECT ${H} store_id FROM orders WHERE id = ?`;
/** Same store, other customer? Store-scoped (order_number has no index of its own before T02). */
export const ORDER_NUMBER_CUSTOMER_IN_STORE = `SELECT ${H} customer_id FROM orders WHERE store_id = ? AND order_number = ? LIMIT 1`;
