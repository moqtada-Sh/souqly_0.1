// Public storefront statements. Those named after db/t01/queries.js keep its exact shape (columns,
// predicates, hint) so the app's digests match the T01/T02 measurements. Phase 4 changes to the T01 text
// (mirrored in queries.js and 02_workload_generate.sql):
//   - store_products / category_products: ", id" tie-breaker in ORDER BY. A third of the products share
//     created_at with another product of the same store, and prices tie too, so without it a row can
//     appear on two pages or on none.
//   - product_detail: "AND p.is_active = 1" (a deactivated product is not public).
// The *_AFTER statements are keyset pagination (the cursor is the last product id; its sort key is read
// back inside the same statement, from the same store), used past the first page.
import { H } from '../db/hint.js';

const PRODUCT_COLS = 'id, sku, title, category, price, stock_qty';

/** Keyset list of stores (stores is the tenant registry, not tenant-owned data). */
export const STORE_LIST = `SELECT ${H} id, name, slug, currency FROM stores WHERE id > ? ORDER BY id LIMIT ?`;

/** Store cards (home page): active product count of each store of a stores page (the ids come from STORE_LIST). */
export const STORE_PRODUCT_COUNTS = `SELECT ${H} store_id, COUNT(*) AS products FROM products WHERE store_id IN (?) AND is_active = 1 GROUP BY store_id`;

/** Store cards: the 4 newest active products of each store of a stores page (public columns only). */
export const STORE_PREVIEWS = `SELECT ${H} store_id, id, category, title FROM (SELECT store_id, id, category, title, ROW_NUMBER() OVER (PARTITION BY store_id ORDER BY created_at DESC, id DESC) AS rn FROM products WHERE store_id IN (?) AND is_active = 1) AS t WHERE rn <= 4 ORDER BY store_id, rn`;

/** T01 store_page */
export const STORE_PAGE = `SELECT ${H} id, tenant_id, name, slug, currency FROM stores WHERE slug = ?`;

/** Stores by id, for marketplace search results (public: name, slug and currency only). */
export const STORES_BY_IDS = `SELECT ${H} id, name, slug, currency FROM stores WHERE id IN (?)`;

/** Category filter of the store page. */
export const STORE_CATEGORIES = `SELECT ${H} category, COUNT(*) AS products FROM products WHERE store_id = ? AND is_active = 1 GROUP BY category ORDER BY category`;

// ---- newest first ----
/** T01 store_products (pages 1-3 by OFFSET, as measured) */
export const STORE_PRODUCTS = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND is_active = 1 ORDER BY created_at DESC, id DESC LIMIT 24 OFFSET ?`;
export const STORE_PRODUCTS_AFTER = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND is_active = 1 AND (created_at, id) < (SELECT created_at, id FROM products WHERE store_id = ? AND id = ?) ORDER BY created_at DESC, id DESC LIMIT 24`;
export const CATEGORY_NEWEST = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND is_active = 1 AND category = ? ORDER BY created_at DESC, id DESC LIMIT 24`;
export const CATEGORY_NEWEST_AFTER = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND is_active = 1 AND category = ? AND (created_at, id) < (SELECT created_at, id FROM products WHERE store_id = ? AND id = ?) ORDER BY created_at DESC, id DESC LIMIT 24`;

// ---- cheapest first ----
/** T01 category_products (its column list has no category: the caller knows it) */
export const CATEGORY_PRODUCTS = `SELECT ${H} id, sku, title, price, stock_qty FROM products WHERE store_id = ? AND is_active = 1 AND category = ? ORDER BY price, id LIMIT 24`;
export const CATEGORY_PRODUCTS_AFTER = `SELECT ${H} id, sku, title, price, stock_qty FROM products WHERE store_id = ? AND is_active = 1 AND category = ? AND (price, id) > (SELECT price, id FROM products WHERE store_id = ? AND id = ?) ORDER BY price, id LIMIT 24`;
export const STORE_CHEAPEST = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND is_active = 1 ORDER BY price, id LIMIT 24`;
export const STORE_CHEAPEST_AFTER = `SELECT ${H} ${PRODUCT_COLS} FROM products WHERE store_id = ? AND is_active = 1 AND (price, id) > (SELECT price, id FROM products WHERE store_id = ? AND id = ?) ORDER BY price, id LIMIT 24`;

/** T01 product_detail + is_active */
export const PRODUCT_DETAIL = `SELECT ${H} p.id, p.sku, p.title, p.category, p.price, p.stock_qty, s.name AS store_name, s.slug FROM products p JOIN stores s ON s.id = p.store_id WHERE p.store_id = ? AND p.id = ? AND p.is_active = 1`;

/** T01 search_in_store (LIKE '%q%': a full scan of the store's products until T02 adds FULLTEXT) */
export const SEARCH_IN_STORE = `SELECT ${H} id, title, price FROM products WHERE store_id = ? AND is_active = 1 AND title LIKE ? ORDER BY title LIMIT 24`;

/** T01 search_marketplace: all stores on purpose (public catalog only); allow-listed in the tenant guard. */
export const SEARCH_MARKETPLACE = `SELECT ${H} id, store_id, title, category, price FROM products WHERE is_active = 1 AND title LIKE ? ORDER BY price LIMIT 24`;
