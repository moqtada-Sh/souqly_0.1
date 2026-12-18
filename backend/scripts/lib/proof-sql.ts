// Read-only target sampling for the isolation proof (LIMIT 1, PK / unique-key / FK-index lookups only).
// These deliberately read across stores to pick the targets of the attacks, so they live with the
// proof script, not in src/sql (where every statement must carry the tenant key).
export const DEMO_STORE = `SELECT id, slug FROM stores WHERE slug = ?`;
export const STORE_BY_ID = `SELECT id, slug FROM stores WHERE id = ?`;
export const PRODUCT_BY_SKU = `SELECT id, price FROM products WHERE store_id = ? AND sku = ?`;
export const FIRST_PRODUCT = `SELECT id FROM products WHERE store_id = ? ORDER BY id LIMIT 1`;
export const NEWEST_ORDER = `SELECT id FROM orders WHERE store_id = ? ORDER BY id DESC LIMIT 1`;
export const REAL_CUSTOMER_LOGIN = `SELECT u.email, u.customer_id, u.store_id, s.slug FROM users u JOIN stores s ON s.id = u.store_id WHERE u.role = 'customer' AND u.store_id <> ? ORDER BY u.id LIMIT 1`;
export const CUSTOMER_NEWEST_ORDER = `SELECT order_number FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 1`;
export const PRODUCT_PRICE = `SELECT price FROM products WHERE id = ?`;
export const PRODUCT_STOCK = `SELECT stock_qty FROM products WHERE id = ?`;
export const ORDER_STATUS = `SELECT status FROM orders WHERE id = ?`;
export const CUSTOMERS_IN_STORE = `SELECT COUNT(*) AS n FROM customers WHERE store_id = ? AND id IN (?)`;
