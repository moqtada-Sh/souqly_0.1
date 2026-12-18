# Appendix: post-T01 statements

Measured 2026-12-18T22:06:39.345Z · souqly_dba through the SSH tunnel · server time from performance_schema (no network in it) ·
5 runs after one warm-up per case · `node db/appendix/post-t01.js`.

These statements were added to the app after the T01 baseline (14–18 Dec), so they are not in the T01/T02 tables.
Each carries the tenant predicate or is on the tenant-guard allow-list with its reason (`backend/tests/sql-tenant-guard.test.ts`).

| statement | endpoint | arguments | median ms | max ms | rows examined | rows sent |
|---|---|---|---|---|---|---|
| `STORE_PRODUCT_COUNTS` | GET /api/stores (store cards: product counts) | store ids of page 1 (24 stores) | **77.39** | 85.15 | 60013 | 24 |
| `STORE_PREVIEWS` | GET /api/stores (store cards: 4 newest products) | store ids of page 1 (24 stores) | **61.11** | 63.53 | 21180 | 96 |
| `DASH_ACTIVE_CUSTOMERS` | GET /api/merchant/dashboard (active customers KPI) | store 1 (most buyers), since 2026-08-14 00:00:00 | **95.31** | 101.17 | 37664 | 1 |
| `DASH_ACTIVE_CUSTOMERS` | same, demo store | store 201, since 2026-11-19 00:00:00 | **0.73** | 0.75 | 1 | 1 |
| `ADMIN_CURRENCIES` | GET /api/admin/reports/daily (currency selector) | — | **0.63** | 0.72 | 211 | 10 |
| `ADMIN_DAILY_GMV_CURRENCY` | GET /api/admin/reports/daily (GMV of one currency) | since 2026-08-14 00:00:00, ILS (44 stores, the largest) | **428.49** | 452.8 | 2041881 | 30 |
| `ADMIN_DAILY_GMV_CURRENCY` | same, smallest currency | since 2026-08-14 00:00:00, INR (2 stores) | **15.79** | 30.73 | 59137 | 30 |
| `INSERT_PRODUCT_VIEW` | POST /api/events/product-view | the app's own single-row inserts into events: product_view + cart events share this digest (224 calls, 2026-12-18 19:17 → 2026-12-18 21:58 UTC) | avg **3.03** · p95 3.8 | 9.4 | — | — |

## STORE_PRODUCT_COUNTS

Added: F0, 18 Dec · `backend/src/sql/catalog.ts`

```sql
SELECT /*+ MAX_EXECUTION_TIME(120000) */ store_id, COUNT(*) AS products FROM products WHERE store_id IN (?) AND is_active = 1 GROUP BY store_id
```

EXPLAIN FORMAT=TREE (store ids of page 1 (24 stores)):

```
-> Group aggregate: count(0)  (cost=6314 rows=212)
    -> Filter: ((products.is_active = 1) and (products.store_id in (1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24)))  (cost=6092 rows=2217)
        -> Index scan on products using uq_products_store_sku  (cost=6092 rows=59879)
```

## STORE_PREVIEWS

Added: F0, 18 Dec · `backend/src/sql/catalog.ts`

```sql
SELECT /*+ MAX_EXECUTION_TIME(120000) */ store_id, id, category, title FROM (SELECT store_id, id, category, title, ROW_NUMBER() OVER (PARTITION BY store_id ORDER BY created_at DESC, id DESC) AS rn FROM products WHERE store_id IN (?) AND is_active = 1) AS t WHERE rn <= 4 ORDER BY store_id, rn
```

EXPLAIN FORMAT=TREE (store ids of page 1 (24 stores)):

```
-> Sort: t.store_id, t.rn  (cost=113741..113741 rows=59879)
    -> Filter: (t.rn <= 4)  (cost=5988..12727 rows=59879)
        -> Table scan on t  (cost=5988..6739 rows=59879)
            -> Materialize  (cost=5988..5988 rows=59879)
                -> Window aggregate: row_number() OVER (PARTITION BY products.store_id ORDER BY products.created_at desc,products.id desc )   (cost=0 rows=59879)
                    -> Sort: products.store_id, products.created_at DESC, products.id DESC  (cost=6092 rows=59879)
                        -> Filter: ((products.is_active = 1) and (products.store_id in (1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24)))  (cost=6092 rows=59879)
                            -> Table scan on products  (cost=6092 rows=59879)
```

## DASH_ACTIVE_CUSTOMERS

Added: F3, 18 Dec · `backend/src/sql/merchant.ts`

```sql
SELECT /*+ MAX_EXECUTION_TIME(120000) */ COUNT(DISTINCT customer_id) AS customers FROM orders WHERE store_id = ? AND created_at >= ? AND status NOT IN ('cancelled', 'refunded')
```

EXPLAIN FORMAT=TREE (store 1 (most buyers), since 2026-08-14 00:00:00):

```
-> Aggregate: count(distinct orders.customer_id)  (cost=39032 rows=1)
    -> Filter: (orders.`status` not in ('cancelled','refunded'))  (cost=33685 rows=53469)
        -> Index range scan on orders using idx_orders_store_newest over (store_id = 1 AND '2026-08-14 00:00:00' <= created_at), with index condition: ((orders.store_id = 1) and (orders.created_at >= TIMESTAMP'2026-08-14 00:00:00'))  (cost=33685 rows=74856)
```

EXPLAIN FORMAT=TREE (store 201, since 2026-11-19 00:00:00):

```
-> Aggregate: count(distinct orders.customer_id)  (cost=0.26 rows=1)
    -> Filter: ((orders.created_at >= TIMESTAMP'2026-11-19 00:00:00') and (orders.`status` not in ('cancelled','refunded')))  (cost=0.255 rows=0.05)
        -> Index lookup on orders using uq_orders_store_number (store_id=201)  (cost=0.255 rows=1)
```

## ADMIN_CURRENCIES

Added: F4, 19 Dec · `backend/src/sql/admin.ts`

```sql
SELECT /*+ MAX_EXECUTION_TIME(120000) */ currency, COUNT(*) AS stores FROM stores GROUP BY currency ORDER BY stores DESC, currency
```

EXPLAIN FORMAT=TREE (—):

```
-> Sort: stores DESC, stores.currency
    -> Table scan on <temporary>
        -> Aggregate using temporary table
            -> Table scan on stores  (cost=20.8 rows=200)
```

## ADMIN_DAILY_GMV_CURRENCY

Added: F4, 19 Dec · `backend/src/sql/admin.ts`

```sql
SELECT /*+ MAX_EXECUTION_TIME(120000) */ DATE(o.created_at) AS d, COUNT(*) AS orders, SUM(o.total) AS gmv FROM stores s JOIN orders o ON o.store_id = s.id AND o.created_at >= ? WHERE s.currency = ? GROUP BY d ORDER BY d
```

EXPLAIN FORMAT=TREE (since 2026-08-14 00:00:00, ILS (44 stores, the largest)):

```
-> Sort: d
    -> Table scan on <temporary>
        -> Aggregate using temporary table
            -> Nested loop inner join  (cost=1278 rows=1314)
                -> Filter: (s.currency = 'ILS')  (cost=20.8 rows=20)
                    -> Table scan on s  (cost=20.8 rows=200)
                -> Filter: (o.created_at >= TIMESTAMP'2026-08-14 00:00:00')  (cost=3.08 rows=65.7)
                    -> Covering index lookup on o using idx_orders_store_created (store_id=s.id)  (cost=3.08 rows=601)
```

EXPLAIN FORMAT=TREE (since 2026-08-14 00:00:00, INR (2 stores)):

```
-> Sort: d
    -> Table scan on <temporary>
        -> Aggregate using temporary table
            -> Nested loop inner join  (cost=1278 rows=1314)
                -> Filter: (s.currency = 'INR')  (cost=20.8 rows=20)
                    -> Table scan on s  (cost=20.8 rows=200)
                -> Filter: (o.created_at >= TIMESTAMP'2026-08-14 00:00:00')  (cost=3.08 rows=65.7)
                    -> Covering index lookup on o using idx_orders_store_created (store_id=s.id)  (cost=3.08 rows=601)
```

## INSERT_PRODUCT_VIEW

Added: F2, 18 Dec · `backend/src/sql/events.ts` · also in `db/t01/queries.js` (writes).

```sql
INSERT INTO events (tenant_id, store_id, customer_id, session_id, event_type, product_id, device, country_code, properties, occurred_at) VALUES (?, ?, ?, ?, 'product_view', ?, ?, ?, NULL, UTC_TIMESTAMP(3))
```

EXPLAIN (nothing is written): select_type=INSERT table=events partitions=p2026_12

The row goes to the current month's partition only (events is RANGE-partitioned by month, T06): one append to that
partition's clustered index plus its entries in the T02 secondary indexes (migrations 005, 006).

## Notes

- `ADMIN_DAILY_GMV_CURRENCY` reads stores (200 rows), then for each store of the currency a covering lookup on
  `idx_orders_store_created` by `store_id` only: the join cannot use `created_at` as a range there, so all of
  that store's orders are read and the window is a filter (rows examined above). It stays under the 2 s admin
  target with no schema change; an index on `(currency, created_at, total)` would cut it to the window, but
  that is a schema change and is not proposed.
- GMV is reported per currency because the platform has 10 (`ADMIN_CURRENCIES`); the T01 `admin_daily_gmv` sum
  mixed them. `stores.currency` = `orders.currency` for every order of the window (0 mismatches, checked 19 Dec).
