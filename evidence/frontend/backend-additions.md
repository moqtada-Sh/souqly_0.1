# Frontend-driven backend additions (approved 18 Dec 2026) — measurements

All timings: server time from performance_schema (median of warm runs), MySQL 8.4 on shopdb_full, read-only runs.

## 1. GET /api/stores: `products` + `preview` per store (home page store cards and souq arcade) — BUILT
Without it each card needs 2 more requests (≈ 49 requests per home load through a ~100 ms tunnel, near the
600/min rate limit). Two statements per page of 24 stores, run in parallel, keyed by the page's own ids:

| statement | SQL | server time | rows examined | plan |
|---|---|---|---|---|
| STORE_PRODUCT_COUNTS | `SELECT store_id, COUNT(*) … FROM products WHERE store_id IN (?) AND is_active = 1 GROUP BY store_id` | 68.9 ms | 60,013 | index scan uq_products_store_sku |
| STORE_PREVIEWS | `ROW_NUMBER() OVER (PARTITION BY store_id ORDER BY created_at DESC, id DESC) <= 4` over the same stores | 54.9 ms | 21,084 | full scan of products (60K rows) |

Both are public (active products, public columns) and not in the T01 mix (queries.js parity unaffected). The
tenant SQL guard allow-lists them with that reason (`store_id IN (ids of the page)` instead of `store_id = ?`).
Note: products is 60K rows, so the full scans cost ~60 ms; they are the first candidates if the home page
ever misses its 1 s target.

## 2. Merchant KPI "active customers" (F3) — measured, to build in F3
"New customers in the last 30 days" would be 0 for every seeded store (customers created 2023-07-30 … 2024-08-31,
orders 2024-09-01 … 2026-09-12). Decided: distinct buyers of the window's orders instead.
`COUNT(DISTINCT customer_id) FROM orders WHERE store_id = ? AND created_at >= ? AND status NOT IN ('cancelled','refunded')`
→ store 1: 93 ms (30,073 buyers, 37,665 rows), store 12: 28 ms; idx_orders_store_newest.

## 3. Admin GMV by currency (F4) — measured, to build in F4
orders carries `currency` (20K-row sample: always equal to the store's currency), so no JOIN is needed.

| variant | server time | rows examined |
|---|---|---|
| today: `DATE(created_at), COUNT(*), SUM(total) … WHERE created_at >= ?` | 154 ms | 324,912 (covering idx_orders_created) |
| by currency: `… , currency … GROUP BY d, currency` | 496 ms | 325,191 (idx_orders_created + row lookups for currency) |
| JOIN stores for the currency | 1,179 ms | 6,000,511 | (rejected)

The UI gets a currency selector (default: the currency with the most orders). 496 ms stays well under the 2 s target.
