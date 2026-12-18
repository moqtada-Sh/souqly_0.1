# T02 — idx_orders_created on orders

`ALTER TABLE orders ADD INDEX idx_orders_created (created_at, total), ALGORITHM=INPLACE, LOCK=NONE`

Why: rank 8 (admin daily GMV, all tenants): date range, covering.

Before: 2026-12-18T14:51:39.634Z · after: 2026-12-18T15:14:54.597Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| admin_daily_gmv | 1 ["2026-08-13 00:00:00"] | 924.5 | 127 | 7.3× | 6000031 → 324912 | 2236.6 → 273.2 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order | 0.51 | 0.509 | 0.667 | 0.62 |
| update_order_status | 0.624 | 0.626 | 0.805 | 0.791 |
| update_order_total | 0.605 | 0.617 | 0.701 | 0.767 |

## Storage

| | before | after |
|---|---|---|
| orders index_length (MB) | 683.4 | 846.1 |
| idx_orders_created (MB) | — | 162.8 (index_length after − before) |
| orders data_length (MB) | 703.0 | 703.0 |

Plans: explain_before_*.txt / explain_after_*.txt
