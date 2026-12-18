// Platform admin statements: global on purpose (T03 rule 4 exception, allow-listed in the tenant guard test).
// The admin role has no store; these run only behind requireRole('admin').
import { H } from '../db/hint.js';

/** T01 admin_tenants */
export const ADMIN_TENANTS = `SELECT ${H} t.id, t.name, t.plan, COUNT(s.id) AS stores FROM tenants t LEFT JOIN stores s ON s.tenant_id = t.id GROUP BY t.id, t.name, t.plan ORDER BY t.id`;

export const ADMIN_STORES = `SELECT ${H} s.id, s.name, s.slug, s.currency, s.tenant_id, t.name AS tenant_name, t.plan, s.created_at FROM stores s JOIN tenants t ON t.id = s.tenant_id WHERE s.id > ? ORDER BY s.id LIMIT 50`;

/** T01 admin_daily_gmv (full scan of orders until T02: no index on created_at) */
export const ADMIN_DAILY_GMV = `SELECT ${H} DATE(created_at) AS d, COUNT(*) AS orders, SUM(total) AS gmv FROM orders WHERE created_at >= ? GROUP BY d ORDER BY d`;

/** Newest order time of the platform (end of idx_orders_created, T02): default end of the report window. */
export const PLATFORM_ANCHOR = `SELECT ${H} MAX(created_at) AS created_at FROM orders`;
