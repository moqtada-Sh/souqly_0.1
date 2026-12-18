# T02 — full load test after the indexes vs T01-final

Before: `evidence\t01\app_before_2026-12-18T14-24-00` · after: `evidence\t01\app_after_t02_2026-12-18T15-41-44`
Same script (`backend/scripts/load-test.ts`), same mix (db/t01/queries.js), 20 rounds, 4 workers, digests reset before each run.

## Per endpoint, client side (ms, includes the ~100 ms network round trip per statement)

| endpoint | calls | p50 before | p50 after | p95 before | p95 after | p95 speed-up | target | met after |
|---|---|---|---|---|---|---|---|---|
| recently_viewed | 4 | 16008 | 206 | 21214 | 211 | 101× | < 2 s | yes |
| dash_funnel | 4 | 11135 | 207 | 17831 | 216 | 82× | < 2 s | yes |
| dash_kpis+daily_sales+top_products+payment_mix+low_stock | 40 | 451 | 225 | 3429 | 486 | 7.1× | < 2 s | yes |
| admin_daily_gmv | 6 | 1383 | 349 | 1639 | 364 | 4.5× | < 2 s | yes |
| merchant_orders_by_status | 60 | 271 | 104 | 848 | 112 | 7.6× | < 1 s | yes |
| search_marketplace | 60 | 247 | 251 | 280 | 277 | 1.0× | < 2 s | yes |
| order_by_number+order_items+order_payment | 80 | 205 | 202 | 239 | 216 | 1.1× | < 1 s | yes |
| category_products | 120 | 205 | 203 | 237 | 217 | 1.1× | < 1 s | yes |
| customer_login | 80 | 211 | 209 | 235 | 239 | 1.0× | < 1 s | yes |
| merchant_customers | 20 | 159 | 107 | 231 | 116 | 2.0× | < 1 s | yes |
| store_products | 200 | 203 | 203 | 223 | 215 | 1.0× | < 1 s | yes |
| search_in_store | 100 | 204 | 202 | 219 | 211 | 1.0× | < 2 s | yes |
| product_detail | 200 | 202 | 201 | 216 | 223 | 1.0× | < 1 s | yes |
| store_page | 200 | 102 | 101 | 121 | 111 | 1.1× | < 1 s | yes |
| order_history | 80 | 104 | 102 | 115 | 110 | 1.0× | < 1 s | yes |
| admin_tenants | 6 | 107 | 102 | 110 | 107 | 1.0× | < 2 s | yes |

## Per statement, server side (performance_schema digests; total database time 246.8 s → 7.7 s)

| statement | calls after | total s before | total s after | avg ms before | avg ms after | rows examined / call before → after |
|---|---|---|---|---|---|---|
| recently_viewed | 4 | 70.34 | 0.01 | 17585 | 1.9 | 44000001 → 251 |
| dash_funnel | 4 | 55.67 | 0.02 | 13919 | 4.2 | 43999992 → 947 |
| dash_top_products | 40 | 25.63 | 0.79 | 641 | 19.6 | 152796 → 7205 |
| dash_payment_mix | 40 | 23.58 | 1.10 | 589 | 27.5 | 128293 → 2459 |
| dash_kpis | 40 | 22.23 | 0.17 | 556 | 4.2 | 122037 → 1244 |
| dash_daily_sales | 40 | 22.14 | 0.18 | 554 | 4.4 | 122068 → 1274 |
| merchant_orders_by_status | 60 | 14.30 | 0.23 | 238 | 3.9 | 78160 → 49 |
| admin_daily_gmv | 6 | 7.33 | 0.83 | 1222 | 139 | 6000030 → 315196 |
| search_marketplace | 60 | 2.42 | 2.77 | 40.4 | 46.2 | 60037 → 60037 |
| merchant_customers | 20 | 1.34 | 0.08 | 66.8 | 4.0 | 11520 → 50 |
| store_products | 200 | 0.32 | 0.29 | 1.6 | 1.4 | 385 → 331 |
| store_page | 820 | 0.30 | 0.29 | 0.4 | 0.4 | 1 → 1 |
| catalog.CATEGORY_NEWEST | 120 | 0.24 | 0.29 | 2.0 | 2.4 | 510 → 697 |
| search_in_store | 100 | 0.16 | 0.13 | 1.6 | 1.3 | 324 → 285 |
| dash_low_stock | 40 | 0.15 | 0.05 | 3.8 | 1.3 | 752 → 293 |
| merchant.STORE_ANCHOR | 44 | 0.13 | 0.02 | 3.0 | 0.5 | 1 → 1 |
| order_items | 80 | 0.13 | 0.07 | 1.6 | 0.9 | 5 → 5 |
| order_payment | 80 | 0.12 | 0.10 | 1.5 | 1.2 | 1 → 1 |
| product_detail | 199 | 0.09 | 0.08 | 0.5 | 0.4 | 1 → 1 |
| order_history | 80 | 0.07 | 0.05 | 0.9 | 0.7 | 47 → 16 |
| order_by_number | 80 | 0.07 | 0.04 | 0.9 | 0.5 | 21 → 1 |
| auth.LOGIN_LOOKUP | 80 | 0.03 | 0.03 | 0.4 | 0.4 | 1 → 1 |
| catalog.STORES_BY_IDS? | 60 | 0.03 | 0.03 | 0.5 | 0.5 | 21 → 21 |
| admin_tenants | 6 | 0.01 | 0.01 | 2.0 | 1.4 | 563 → 563 |
| orders.PRODUCTS_BY_IDS? | 4 | 0.01 | 0.00 | 1.3 | 0.7 | 9 → 8 |
| admin.PLATFORM_ANCHOR | 6 | 0.00 | 0.00 | 0.3 | 0.3 | 1 → 1 |
