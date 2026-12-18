# T01 — ten slowest Souqly statements (app_before)

Ranked by total time (SUM_TIMER_WAIT) from performance_schema.events_statements_summary_by_digest, schema shopdb_full, measured 2026-12-18 14:24:03.

| rank | name | calls | total_s | avg_ms | p95_ms | max_ms | rows_examined | rows_sent | examined_per_sent | no_index | sort_rows | tmp_tables | tmp_disk_tables | errors |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | recently_viewed | 4 | 70.34 | 17584.6 | 21877.6 | 21008.5 | 176000005 | 37 | 4756757 | 4 | 37 | 4 | 0 | 0 |
| 2 | dash_funnel | 4 | 55.67 | 13918.7 | 18197 | 17624.8 | 175999968 | 28 | 6285713 | 4 | 0 | 4 | 0 | 0 |
| 3 | dash_top_products | 40 | 25.63 | 640.8 | 3311.3 | 5249.9 | 6111834 | 400 | 15280 | 0 | 400 | 40 | 0 | 0 |
| 4 | dash_payment_mix | 40 | 23.58 | 589.4 | 2884 | 4876.2 | 5131739 | 718 | 7147 | 0 | 0 | 40 | 0 | 0 |
| 5 | dash_kpis | 40 | 22.23 | 555.7 | 2398.8 | 4864.3 | 4881490 | 40 | 122037 | 0 | 0 | 0 | 0 | 0 |
| 6 | dash_daily_sales | 40 | 22.14 | 553.6 | 2398.8 | 4864.8 | 4882707 | 1217 | 4012 | 0 | 1217 | 40 | 0 | 0 |
| 7 | merchant_orders_by_status | 60 | 14.3 | 238.4 | 758.6 | 1484.5 | 4689573 | 3000 | 1563 | 0 | 3000 | 0 | 0 | 0 |
| 8 | admin_daily_gmv | 6 | 7.33 | 1221.8 | 1445.4 | 1434.6 | 36000180 | 180 | 200001 | 6 | 180 | 6 | 0 | 0 |
| 9 | search_marketplace | 60 | 2.42 | 40.4 | 55 | 85.6 | 3602220 | 1440 | 2502 | 60 | 1440 | 0 | 0 | 0 |
| 10 | merchant_customers | 20 | 1.34 | 66.8 | 131.8 | 207 | 230397 | 1000 | 230 | 0 | 1000 | 0 | 0 | 0 |
