# T01-final — root causes of the ten slowest Souqly statements (app_before, official T01 table)

Measured 18 Dec 2026 14:22–14:24 UTC by driving the real API (`backend/scripts/load-test.ts`):
- 1260 requests over 108 s, 4 workers, 0 errors;
- digests reset first; no index added since the 14 Dec baseline.

Files:
- Ranking: `top10.md` / `all_app_statements.csv` (26 statement shapes).
- Plans: `explain/qNN_*.txt`.
- Client side: `load/summary.md`.

Each plan is read with the six questions of T01 slide 33:
1. Is the table read in full?
2. Which index is used, and how much of it?
3. How many rows are examined per row returned?
4. Is there a sort or a temporary table, and what is its input?
5. Is the join order right?
6. How far is the estimate from the actual count?

| # | Statement | Plan reading (six questions) | Root cause | Planned fix (T02) |
|---|---|---|---|---|
| 1 | `recently_viewed`: `events` by store, customer, event_type; GROUP BY product; top 10 (4 calls, 70.3 s, avg 17.6 s) | (1) **Table scan on events, 44e6 rows** (19.0 s of 24.3 s); (2) no index; (3) 44M read → 43 match → 10 returned (4.76M examined per row sent); (4) temp table for GROUP BY on 43 rows + top-10 sort; (6) estimate 59,386 vs actual 43 | **Missing index**: `events` has only the PK, so every tenant query reads all 44M rows | `events (store_id, customer_id, event_type, occurred_at, product_id)`: equalities, then covering |
| 2 | `dash_funnel`: `events` by store, last 7 days, GROUP BY event_type (4 calls, 55.7 s, avg 13.9 s) | (1) **Table scan on events, 44e6 rows**; (3) 44M → 3,321 match → 7 groups; (4) temp table; (6) estimate 1.39M vs actual 3,321 | **Missing index on `(store_id, occurred_at)`**: the date range prunes nothing | `events (store_id, occurred_at, event_type)`, covering; T06: monthly RANGE partitions on `occurred_at` |
| 3 | `dash_top_products`: `orders ⋈ order_items ⋈ products`, store, 30 days (40 calls, 25.6 s, avg 641 ms, p95 3.3 s) | (2) `fk_orders_store` (store_id only); (3) **111,995 orders read → 5,903 in range** (1.83 s); (5) order → items → product is right; 5,903 lookups into `order_items` 0.14 ms each ≈ 0.8 s; (4) temp table 830 groups + top-10 sort | **Date not in the orders index**: every order of the store is read to keep the last 30 days. After that come random reads into the 13M-row `order_items` | `orders (store_id, created_at, total)`; then `order_items (order_id, product_id, quantity, line_total)` covering |
| 4 | `dash_payment_mix`: `payments ⋈ orders`, store, 30 days (40 calls, 23.6 s, avg 589 ms, p95 2.9 s) | (2) `fk_orders_store`; (3) 111,995 read → 5,903 in range → 20 groups; (5) orders first, then `fk_payments_order` (0.06 ms each) is right; (4) temp table | **Same: date not in the orders index** | `orders (store_id, created_at, total)` |
| 5 | `dash_kpis`: count/sum/avg, store, 30 days, status filter (40 calls, 22.2 s, p95 2.4 s) | (2) `fk_orders_store`; (3) **111,995 read → 5,653 kept**; 122,037 examined per row sent (one row); no temp table | **Same**. `status NOT IN (…)` is a filter on the kept rows; the range is on `created_at` | `orders (store_id, created_at, total)`: range on the 2nd column. `status` is read from the row (only 5,903 rows) |
| 6 | `dash_daily_sales`: store, 30 days, GROUP BY day (40 calls, 22.1 s, p95 2.4 s) | (2) `fk_orders_store`; (3) 111,995 → 5,903 → 30 days; (4) temp table + sort of 30 rows | **Same** | `orders (store_id, created_at, total)`: **covering**, so the 5,903 rows are read from the index only |
| 7 | `merchant_orders_by_status`: newest 50 (60 calls, 14.3 s, avg 238 ms, p95 759 ms; worst sample 1.37 s on store 1) | (2) `fk_orders_store`; (3) **719,310 orders of store 1 read → 75,011 'paid' → 50 returned**; (4) **filesort** of 75,011 rows for the top 50; (6) estimate 1.43M vs 719K | **Wrong column order**: the index has only `store_id`. `status` is filtered and `created_at` sorted after the read. The cost grows with store size (tenant skew) | `orders (store_id, status, created_at)`: equalities first, then the sort column. Reads 50 index entries backwards, no sort |
| 8 | `admin_daily_gmv`: all tenants, 30 days (6 calls, 7.3 s, avg 1.2 s) | (1) **Table scan on orders, 6e6 rows**; (3) 6M → 315,166 in range → 30 days; (4) temp table + sort | **No index starting with `created_at`**: a platform report filters on date only | `orders (created_at, total)`, covering: a platform-wide report index (T03) |
| 9 | `search_marketplace`: `title LIKE '%word%'`, cheapest 24 (60 calls, 2.4 s, avg 40 ms) | (1) **Table scan on products, 60,013 rows**; (3) 60K → 3,896 → 24; (4) top-24 sort by price | **Predicate cannot use an index**: a B-tree cannot serve a leading `%`. Cheap today because products is small (60K); grows linearly | `FULLTEXT (title)` + `MATCH … AGAINST` (D3); Elasticsearch as the bonus path |
| 10 | `merchant_customers`: newest 50 of a store (20 calls, 1.3 s, avg 67 ms, worst 261 ms) | (2) `uq_customers_store_email`, leftmost column only (store_id); (3) 43,995 customers of store 5 → 50; (4) **filesort** of 43,995 rows for the top 50 | **Sort column not in the index**: the only store_id index is ordered by email | `customers (store_id, created_at)`: new candidate (not in the 14 Dec list). InnoDB appends the PK, so `, id DESC` is free |

## What the app-driven ranking says (vs the 14 Dec generator baseline)
- **`events` is still the largest share: 126 s of 247 s measured (51 %).** Ranks 1–2 make 8 calls, and each one reads all
  44M rows to return at most 10 rows. The share is lower than in the baseline (86 %) for two reasons: `session_events` has no endpoint, and
  the dashboard now runs 40 times instead of 2–4 times.
- **The merchant dashboard is the new hot spot: ranks 3–6 = 93.6 s (38 %).**
  - One `GET /merchant/dashboard` runs four `orders` statements, and each one reads **every order of the store**
    through `fk_orders_store` to keep the last 30 days (store 12: 111,995 read → 5,903 used).
  - The client p95 of the dashboard request is **3.4 s (target < 2 s)**. The cost follows the store's size: store 1 has 719K orders.
  - One index, `orders (store_id, created_at, total)`, serves all four blocks.
- **`order_by_number` left the top 10 (rank 21, avg 0.9 ms; baseline p95 4.2 s).** The app's statement carries
  `customer_id = ?`, because a shopper sees only their own orders (T03). The optimizer uses `fk_orders_customer`: about 21 rows
  per call instead of the whole store. The statement's shape fixed it, not an index.
  `UNIQUE (store_id, order_number)` stays a T02 candidate for integrity and for merchant lookups, not for speed here.
- **Estimates are far off where no index has the column**: rank 1 estimates 59,386 rows and finds 43; rank 2 estimates 1.39M and finds 3,321;
  rank 7 estimates 1.43M and finds 719K.
- **App-only statements are all fast:**
  - `merchant.STORE_ANCHOR` (the dashboard "now"): 3 ms;
  - `auth.LOGIN_LOOKUP`: 0.4 ms;
  - `catalog.CATEGORY_NEWEST`: 2 ms.
- **Store and product pages take about 100–200 ms at the client but 0.4–2 ms in the database.** The difference is the network round trip to
  the server (RTT ≈ 100 ms per statement), not the queries.

## T02 order (largest measured time saved first)
1. `events (store_id, customer_id, event_type, occurred_at, product_id)`: rank 1.
2. `events (store_id, occurred_at, event_type)`: rank 2. Long build on 44M rows: estimate the time and check disk first; built into the
   partitioned copy if T06 comes first.
3. `orders (store_id, created_at, total)`: ranks 3–6.
4. `orders (store_id, status, created_at)`: rank 7.
5. `orders (created_at, total)`: rank 8.
6. `order_items (order_id, product_id, quantity, line_total)`: rank 3's second half.
7. `products FULLTEXT (title)`: rank 9 (D3).
8. `customers (store_id, created_at)`: rank 10.
9. `UNIQUE orders (store_id, order_number)`: integrity (candidate key per store).
