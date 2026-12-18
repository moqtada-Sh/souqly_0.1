# T02 — idx_orders_store_status_created on orders

`ALTER TABLE orders ADD INDEX idx_orders_store_status_created (store_id, status, created_at), ALGORITHM=INPLACE, LOCK=NONE`

Why: rank 7 (merchant orders by status): equalities, then the sort column; no filesort.

Before: 2026-12-18T14:50:57.691Z · after: 2026-12-18T15:13:59.273Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| merchant_orders_by_status | 1 [1,"paid"] | 991.8 | 1.6 | 619.9× | 719360 → 50 | 984.2 → 1.1 |
| merchant_orders_by_status | 2 [12,"paid"] | 202.4 | 1.8 | 112.4× | 112045 → 50 | 220.3 → 1.5 |
| merchant_orders_by_status | 3 [197,"paid"] | 6 | 1.1 | 5.5× | 1064 → 50 | 4.5 → 1.1 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order | 0.511 | 0.504 | 0.599 | 0.603 |
| update_order_status | 0.606 | 0.633 | 0.795 | 0.769 |
| update_order_total | 0.592 | 0.62 | 0.682 | 0.742 |

## Storage

| | before | after |
|---|---|---|
| orders index_length (MB) | 527.6 | 683.4 |
| idx_orders_store_status_created (MB) | — | 155.8 (index_length after − before) |
| orders data_length (MB) | 703.0 | 703.0 |

Plans: explain_before_*.txt / explain_after_*.txt
