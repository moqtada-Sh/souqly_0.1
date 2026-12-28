// Platform admin statements: global on purpose (T03 rule 4 exception, allow-listed in the tenant guard test).
// The admin role has no store; these run only behind requireRole('admin').
import { H } from '../db/hint.js';

/** T01 admin_tenants */
export const ADMIN_TENANTS = `SELECT ${H} t.id, t.name, t.plan, COUNT(s.id) AS stores FROM tenants t LEFT JOIN stores s ON s.tenant_id = t.id GROUP BY t.id, t.name, t.plan ORDER BY t.id`;

export const ADMIN_STORES = `SELECT ${H} s.id, s.name, s.slug, s.currency, s.tenant_id, t.name AS tenant_name, t.plan, s.created_at FROM stores s JOIN tenants t ON t.id = s.tenant_id WHERE s.id > ? ORDER BY s.id LIMIT 50`;

/** T01 admin_daily_gmv (full scan of orders until T02: no index on created_at). Kept for the T01/T02 measurements;
 * the app now reports per currency (ADMIN_DAILY_GMV_CURRENCY): this sum mixes 10 currencies. */
export const ADMIN_DAILY_GMV = `SELECT ${H} DATE(created_at) AS d, COUNT(*) AS orders, SUM(total) AS gmv FROM orders WHERE created_at >= ? GROUP BY d ORDER BY d`;

/**
 * Daily GMV of one currency (F4 report; GMV is never summed across currencies). Not in queries.js (post-T01, see
 * evidence/appendix/post-t01-statements.md). The currency is the store's: checkout writes orders.currency =
 * stores.currency (0 mismatches in the 30-day window, checked 19 Dec). Covering: stores scan, then
 * idx_orders_store_created (store_id, created_at, status, total) per store of that currency.
 * Window [since, until] on both ends (B8, 28 Dec: without the upper bound, orders after the report's end date, e.g. the
 * demo store's orders dated today, appeared as extra days). Args: since, until, currency.
 */
export const ADMIN_DAILY_GMV_CURRENCY = `SELECT ${H} DATE(o.created_at) AS d, COUNT(*) AS orders, SUM(o.total) AS gmv FROM stores s JOIN orders o ON o.store_id = s.id AND o.created_at >= ? AND o.created_at <= ? WHERE s.currency = ? GROUP BY d ORDER BY d`;

/** Currencies of the platform with their store counts (the report's currency selector). 200 rows of stores. */
export const ADMIN_CURRENCIES = `SELECT ${H} currency, COUNT(*) AS stores FROM stores GROUP BY currency ORDER BY stores DESC, currency`;

/** Newest order time of the platform (end of idx_orders_created, T02): default end of the report window. */
export const PLATFORM_ANCHOR = `SELECT ${H} MAX(created_at) AS created_at FROM orders`;

/** X1 shard map page and /metrics: the shards of the directory (2 rows, on shard 0). */
export const ADMIN_SHARDS = `SELECT ${H} shard_id, name, status, id_base FROM shards ORDER BY shard_id`;

/** X1: every store with its shard and state (shard_map PK, 200 rows, joined to stores and tenants by PK, on shard 0). */
export const ADMIN_SHARD_MAP = `SELECT ${H} m.store_id, m.shard_id, m.state, m.version, m.updated_at, s.name, s.slug, s.currency, t.plan FROM shard_map m JOIN stores s ON s.id = m.store_id JOIN tenants t ON t.id = s.tenant_id ORDER BY m.store_id`;

/** X1: the fence rows of one shard by state (store_shard_state, one row per store copy on that shard). */
export const ADMIN_SHARD_FENCE = `SELECT ${H} state, COUNT(*) AS n FROM store_shard_state GROUP BY state`;
