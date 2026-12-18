# T02 — idx_orders_store_created on orders

`ALTER TABLE orders ADD INDEX idx_orders_store_created (store_id, created_at, status, total), ALGORITHM=INPLACE, LOCK=NONE`

Why: ranks 3–6 (merchant dashboard): range on created_at inside the store; status + total make kpis/daily covering.

Before: 2026-12-18T14:30:36.224Z · after: 2026-12-18T14:40:35.070Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| dash_kpis | 1 [1,"2026-08-13 23:58:21"] | 931.1 | 34.1 | 27.3× | 719310 → 37665 | 929.7 → 49.4 |
| dash_kpis | 2 [12,"2026-08-13 23:59:37"] | 216.8 | 5.8 | 37.4× | 111995 → 5903 | 213.4 → 9.7 |
| dash_kpis | 3 [197,"2026-08-12 18:45:12"] | 5.4 | 0.5 | 10.8× | 1014 → 47 | 5.2 → 0.9 |
| dash_daily_sales | 1 [1,"2026-08-13 23:58:21"] | 910.1 | 42.7 | 21.3× | 719341 → 37696 | 967.3 → 43.7 |
| dash_daily_sales | 2 [12,"2026-08-13 23:59:37"] | 200 | 7.4 | 27.0× | 112025 → 5933 | 190 → 7.3 |
| dash_daily_sales | 3 [197,"2026-08-12 18:45:12"] | 6 | 0.7 | 8.6× | 1038 → 71 | 4 → 0.7 |
| dash_payment_mix | 1 [1,"2026-08-13 23:58:21"] | 1039.6 | 134.2 | 7.7× | 756185 → 74540 | 1048 → 169.4 |
| dash_payment_mix | 2 [12,"2026-08-13 23:59:37"] | 213.1 | 41.3 | 5.2× | 117779 → 11687 | 215 → 25 |
| dash_payment_mix | 3 [197,"2026-08-12 18:45:12"] | 5.9 | 1.4 | 4.2× | 1063 → 96 | 4.4 → 0.9 |
| dash_top_products | 1 [1,"2026-08-13 23:58:21"] | 1232.5 | 340.7 | 3.6× | 900630 → 218985 | 1274.2 → 366.9 |
| dash_top_products | 2 [12,"2026-08-13 23:59:37"] | 245.3 | 57.4 | 4.3× | 140301 → 34209 | 243.8 → 59.3 |
| dash_top_products | 3 [197,"2026-08-12 18:45:12"] | 6.3 | 2.3 | 2.7× | 1260 → 293 | 3.9 → 1.3 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order | 0.475 | 0.486 | 0.558 | 0.617 |
| update_order_status | 0.535 | 0.583 | 0.641 | 0.801 |
| update_order_total | 0.535 | 0.592 | 0.638 | 0.685 |

## Storage

| | before | after |
|---|---|---|
| orders index_length (MB) | 322.8 | 527.6 |
| idx_orders_store_created (MB) | — | 204.9 (index_length after − before) |
| orders data_length (MB) | 691.0 | 703.0 |

Plans: explain_before_*.txt / explain_after_*.txt
