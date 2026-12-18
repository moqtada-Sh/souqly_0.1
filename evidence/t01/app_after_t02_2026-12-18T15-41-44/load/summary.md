# T01-final load test (app_after_t02)

Real API (in-process app, random port), mix = db/t01/queries.js perRound/maxCalls, 20 rounds, 4 workers, 1260 requests.
Window: 2026-12-18T15:40:47.999Z → 2026-12-18T15:41:44.951Z (57 s). Digests reset: yes.
Sampled: 200 stores, 60 products, 40 search words; 40 merchant tokens, 45 customer tokens.

Client-side latency (ms) per endpoint, sorted by total time; db = Server-Timing db part.

| endpoint (T01 statements) | calls | errors | p50 | p95 | max | db p50 | db p95 | total s |
|---|---|---|---|---|---|---|---|---|
| product_detail | 200 | 0 | 201.3 | 223.3 | 303.4 | 198.9 | 220.7 | 41.1 |
| store_products | 200 | 0 | 202.6 | 215.2 | 317.0 | 200.2 | 211.9 | 41.0 |
| category_products | 120 | 0 | 203.1 | 216.8 | 233.8 | 200.5 | 214.6 | 24.6 |
| store_page | 200 | 0 | 101.3 | 110.9 | 207.6 | 99.1 | 104.7 | 20.7 |
| search_in_store | 100 | 0 | 201.8 | 210.9 | 219.1 | 199.6 | 209.1 | 20.3 |
| customer_login | 80 | 0 | 209.4 | 238.7 | 302.0 | 99.6 | 118.6 | 17.0 |
| order_by_number+order_items+order_payment | 80 | 0 | 202.4 | 216.4 | 237.0 | 199.6 | 212.6 | 16.4 |
| search_marketplace | 60 | 0 | 250.9 | 276.6 | 304.2 | 248.5 | 274.3 | 15.1 |
| dash_kpis+daily_sales+top_products+payment_mix+low_stock | 40 | 0 | 224.6 | 485.6 | 509.4 | 222.2 | 483.2 | 10.0 |
| order_history | 80 | 0 | 102.4 | 109.7 | 163.2 | 99.4 | 105.4 | 8.3 |
| merchant_orders_by_status | 60 | 0 | 104.2 | 111.9 | 200.0 | 101.7 | 108.7 | 6.4 |
| merchant_customers | 20 | 0 | 106.5 | 116.1 | 120.5 | 103.5 | 106.4 | 2.2 |
| admin_daily_gmv | 6 | 0 | 348.9 | 364.4 | 364.4 | 345.1 | 360.9 | 2.1 |
| dash_funnel | 4 | 0 | 207.3 | 216.3 | 216.3 | 203.6 | 209.1 | 0.8 |
| recently_viewed | 4 | 0 | 205.5 | 211.0 | 211.0 | 201.7 | 209.0 | 0.8 |
| admin_tenants | 6 | 0 | 102.1 | 107.4 | 107.4 | 99.8 | 102.7 | 0.6 |

Errors: none
