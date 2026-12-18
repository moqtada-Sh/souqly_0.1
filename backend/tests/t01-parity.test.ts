// Rule: the app runs the T01 statements verbatim (db/t01/queries.js), so the T01/T02 measurements are the
// app's real workload. A change to one side without the other fails here.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { H } from '../src/db/hint.js';
import * as ADMIN from '../src/sql/admin.js';
import * as CATALOG from '../src/sql/catalog.js';
import * as EVENTS from '../src/sql/events.js';
import * as MERCHANT from '../src/sql/merchant.js';
import * as ORDERS from '../src/sql/orders.js';

const require = createRequire(import.meta.url);
const t01 = require('../../db/t01/queries.js') as { name: string; sql: string }[] & { writes: { name: string; sql: string }[] };
const T01_HINT = '/*+ MAX_EXECUTION_TIME(120000) */';

const APP: Record<string, string> = {
  store_page: CATALOG.STORE_PAGE,
  store_products: CATALOG.STORE_PRODUCTS,
  category_products: CATALOG.CATEGORY_PRODUCTS,
  product_detail: CATALOG.PRODUCT_DETAIL,
  search_in_store: CATALOG.SEARCH_IN_STORE,
  search_marketplace: CATALOG.SEARCH_MARKETPLACE,
  order_history: ORDERS.ORDER_HISTORY,
  order_by_number: ORDERS.ORDER_BY_NUMBER,
  order_items: ORDERS.ORDER_ITEMS,
  order_payment: ORDERS.ORDER_PAYMENT,
  recently_viewed: ORDERS.RECENTLY_VIEWED,
  merchant_orders_by_status: MERCHANT.MERCHANT_ORDERS_BY_STATUS,
  dash_kpis: MERCHANT.DASH_KPIS,
  dash_daily_sales: MERCHANT.DASH_DAILY_SALES,
  dash_top_products: MERCHANT.DASH_TOP_PRODUCTS,
  dash_payment_mix: MERCHANT.DASH_PAYMENT_MIX,
  dash_low_stock: MERCHANT.DASH_LOW_STOCK,
  merchant_customers: MERCHANT.MERCHANT_CUSTOMERS,
  dash_funnel: MERCHANT.DASH_FUNNEL,
  admin_daily_gmv: ADMIN.ADMIN_DAILY_GMV,
  admin_tenants: ADMIN.ADMIN_TENANTS,
};
// Not run by the app as in T01: customer_login (one JOIN statement with the users table, LOGIN_LOOKUP,
// phase 3) and session_events (no endpoint; it would need a tenant predicate first).

describe('app SQL = db/t01/queries.js', () => {
  it.each(Object.entries(APP))('%s', (name, sql) => {
    const ref = t01.find((q) => q.name === name);
    expect(ref, `${name} missing from queries.js`).toBeDefined();
    expect(sql.replace(H, T01_HINT)).toBe(ref?.sql);
  });
});

describe('app writes = db/t01/queries.js writes', () => {
  it('product_view_insert', () => {
    expect(t01.writes.find((w) => w.name === 'product_view_insert')?.sql).toBe(EVENTS.INSERT_PRODUCT_VIEW);
  });
  it('writes stay out of the read workload', () => {
    expect(t01.some((q) => /^\s*INSERT\b/i.test(q.sql))).toBe(false);
  });
});
