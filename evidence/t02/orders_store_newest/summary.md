# T02 — idx_orders_store_newest on orders

`ALTER TABLE orders DROP INDEX fk_orders_store, ADD INDEX idx_orders_store_newest (store_id, created_at), ALGORITHM=INPLACE, LOCK=NONE`

Why: replace fk_orders_store (store_id): the FK stays covered, and GET /merchant/orders without status gets (store_id, created_at, id) order for ORDER BY created_at DESC, id DESC.

Before: 2026-12-18T15:27:53.869Z · after: 2026-12-18T15:28:53.122Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| merchant.MERCHANT_ORDERS | 1 [1] | 1025.2 | 1.5 | 683.5× | 719360 → 50 | 1305.2 → 2 |
| merchant.MERCHANT_ORDERS | 2 [12] | 220.5 | 1.7 | 129.7× | 112045 → 50 | 226.3 → 4.7 |
| merchant.MERCHANT_ORDERS | 3 [197] | 6 | 1.1 | 5.5× | 1064 → 50 | 4.4 → 2.1 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order | 0.536 | 0.543 | 0.664 | 0.663 |
| update_order_status | 0.655 | 0.653 | 0.793 | 0.791 |
| update_order_total | 0.624 | 0.641 | 0.758 | 0.771 |

## Storage

| | before | after |
|---|---|---|
| orders index_length (MB) | 1055.1 | 1083.0 |
| idx_orders_store_newest (MB) | — | 28.0 (index_length after − before) |
| orders data_length (MB) | 703.0 | 703.0 |

Plans: explain_before_*.txt / explain_after_*.txt
