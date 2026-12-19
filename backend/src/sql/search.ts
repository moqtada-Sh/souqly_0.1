// X3 search statements. Elasticsearch returns product ids in rank order; these read the rows back from MySQL, so
// prices and availability are always current and the store predicate stays in SQL (T03 rule 4). Not T01
// statements (they did not exist when T01/T02 were measured); the T01 LIKE statements in catalog.ts stay as they
// are and are still what runs with SEARCH_ENGINE=mysql and on every fallback.
import { H } from '../db/hint.js';

/** In-store search results: the ids Elasticsearch ranked, restricted again to the store and to active products. */
export const SEARCH_HYDRATE_IN_STORE = `SELECT ${H} id, title, price FROM products WHERE store_id = ? AND is_active = 1 AND id IN (?)`;

/** Marketplace search results: all stores on purpose (public catalog), active products, public columns only. */
export const SEARCH_HYDRATE_MARKETPLACE = `SELECT ${H} id, store_id, title, category, price FROM products WHERE is_active = 1 AND id IN (?)`;

/** Write-through: the product row as the index stores it, read after the merchant's change committed. */
export const PRODUCT_FOR_INDEX = `SELECT ${H} id, tenant_id, store_id, sku, title, category, price, is_active, created_at FROM products WHERE store_id = ? AND id = ?`;
