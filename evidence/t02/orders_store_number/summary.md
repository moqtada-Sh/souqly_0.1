# T02 — uq_orders_store_number on orders

`ALTER TABLE orders ADD UNIQUE INDEX uq_orders_store_number (store_id, order_number), ALGORITHM=INPLACE, LOCK=NONE`

Why: integrity: an order number is unique inside its store (T03 rule 2); duplicate check 18 Dec = 0.

Before: 2026-12-18T15:23:12.896Z · after: 2026-12-18T15:27:17.365Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| order_by_number | 1 [22,858606,"S022-00005491"] | 0.7 | 0.5 | 1.4× | 3 → 1 | 8.9 → 1.1 |
| order_by_number | 2 [28,938713,"S028-00023000"] | 0.6 | 0.5 | 1.2× | 4 → 1 | 4.1 → 0.4 |
| order_by_number | 3 [4,334480,"S004-00223392"] | 0.8 | 0.4 | 2.0× | 15 → 1 | 5.5 → 1 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order | 0.518 | 0.53 | 0.634 | 0.641 |
| update_order_status | 0.625 | 0.64 | 0.762 | 0.777 |
| update_order_total | 0.609 | 0.653 | 0.75 | 0.832 |

## Storage

| | before | after |
|---|---|---|
| orders index_length (MB) | 846.1 | 1055.1 |
| uq_orders_store_number (MB) | — | 208.9 (index_length after − before) |
| orders data_length (MB) | 703.0 | 703.0 |

Plans: explain_before_*.txt / explain_after_*.txt
