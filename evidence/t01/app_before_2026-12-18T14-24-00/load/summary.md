# T01-final load test (app_before)

Real API (in-process app, random port), mix = db/t01/queries.js perRound/maxCalls, 20 rounds, 4 workers, 1260 requests.
Window: 2026-12-18T14:22:11.931Z → 2026-12-18T14:24:00.312Z (108 s). Digests reset: yes.
Sampled: 200 stores, 60 products, 40 search words; 40 merchant tokens, 45 customer tokens.

Client-side latency (ms) per endpoint, sorted by total time; db = Server-Timing db part.

| endpoint (T01 statements) | calls | errors | p50 | p95 | max | db p50 | db p95 | total s |
|---|---|---|---|---|---|---|---|---|
| recently_viewed | 4 | 0 | 16008.2 | 21214.0 | 21214.0 | 16005.9 | 21210.0 | 71.2 |
| dash_funnel | 4 | 0 | 11134.7 | 17830.7 | 17830.7 | 11130.9 | 17826.9 | 56.5 |
| store_products | 200 | 0 | 203.1 | 223.1 | 308.5 | 200.4 | 219.8 | 41.2 |
| product_detail | 200 | 0 | 201.7 | 215.5 | 299.5 | 199.4 | 211.9 | 40.8 |
| dash_kpis+daily_sales+top_products+payment_mix+low_stock | 40 | 0 | 450.8 | 3428.6 | 5456.6 | 444.4 | 3424.9 | 34.6 |
| category_products | 120 | 0 | 204.5 | 237.4 | 405.9 | 201.6 | 234.7 | 25.2 |
| store_page | 200 | 0 | 102.1 | 121.3 | 199.8 | 99.5 | 119.0 | 21.1 |
| merchant_orders_by_status | 60 | 0 | 270.8 | 848.2 | 1587.2 | 267.2 | 844.9 | 20.6 |
| search_in_store | 100 | 0 | 203.5 | 218.5 | 239.3 | 200.5 | 213.6 | 20.5 |
| customer_login | 80 | 0 | 210.7 | 235.3 | 306.9 | 99.6 | 118.4 | 17.1 |
| order_by_number+order_items+order_payment | 80 | 0 | 205.4 | 238.6 | 470.1 | 201.7 | 236.2 | 17.0 |
| search_marketplace | 60 | 0 | 246.7 | 279.9 | 368.5 | 244.1 | 276.7 | 14.9 |
| order_history | 80 | 0 | 104.2 | 114.6 | 286.7 | 100.5 | 107.1 | 8.7 |
| admin_daily_gmv | 6 | 0 | 1383.4 | 1639.1 | 1639.1 | 1377.5 | 1633.9 | 8.6 |
| merchant_customers | 20 | 0 | 158.9 | 231.2 | 310.8 | 155.4 | 228.2 | 3.4 |
| admin_tenants | 6 | 0 | 107.1 | 110.4 | 110.4 | 103.5 | 104.3 | 0.6 |

Errors: none
