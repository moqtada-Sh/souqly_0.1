# T01 — ten slowest Souqly statements (app_after_t02)

Ranked by total time (SUM_TIMER_WAIT) from performance_schema.events_statements_summary_by_digest, schema shopdb_full, measured 2026-12-18 15:41:48.

| rank | name | calls | total_s | avg_ms | p95_ms | max_ms | rows_examined | rows_sent | examined_per_sent | no_index | sort_rows | tmp_tables | tmp_disk_tables | errors |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | search_marketplace | 60 | 2.77 | 46.2 | 55 | 55.6 | 3602220 | 1440 | 2502 | 60 | 1440 | 0 | 0 | 0 |
| 2 | dash_payment_mix | 40 | 1.1 | 27.5 | 91.2 | 284.1 | 98342 | 587 | 168 | 0 | 0 | 40 | 0 | 0 |
| 3 | admin_daily_gmv | 6 | 0.83 | 139 | 166 | 161.2 | 1891176 | 180 | 10507 | 0 | 180 | 6 | 0 | 0 |
| 4 | dash_top_products | 40 | 0.79 | 19.6 | 69.2 | 86.5 | 288203 | 400 | 721 | 0 | 400 | 40 | 0 | 0 |
| 5 | catalog.CATEGORY_NEWEST | 120 | 0.29 | 2.4 | 7.2 | 9.6 | 83686 | 2488 | 34 | 0 | 2488 | 0 | 0 | 0 |
| 6 | store_page | 820 | 0.29 | 0.4 | 0.5 | 0.8 | 820 | 820 | 1 | 0 | 0 | 0 | 0 | 0 |
| 7 | store_products | 200 | 0.29 | 1.4 | 3 | 4.6 | 66198 | 4736 | 14 | 0 | 9656 | 0 | 0 | 0 |
| 8 | merchant_orders_by_status | 60 | 0.23 | 3.9 | 10 | 11.1 | 2944 | 2944 | 1 | 0 | 0 | 0 | 0 | 0 |
| 9 | dash_daily_sales | 40 | 0.18 | 4.4 | 11 | 25.7 | 50969 | 1202 | 42 | 0 | 1202 | 40 | 0 | 0 |
| 10 | dash_kpis | 40 | 0.17 | 4.2 | 11 | 25.8 | 49767 | 40 | 1244 | 0 | 0 | 0 | 0 | 0 |
