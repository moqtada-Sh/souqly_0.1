# T02 — idx_items_order_product on order_items

`ALTER TABLE order_items ADD INDEX idx_items_order_product (order_id, product_id, quantity, line_total), ALGORITHM=INPLACE, LOCK=NONE`

Why: rank 3, second half: items of each order read from the index only.

Before: 2026-12-18T14:52:22.068Z · after: 2026-12-18T15:16:12.778Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| dash_top_products | 1 [1,"2026-08-13 23:58:21"] | 363.8 | 347.4 | 1.0× | 218985 → 218985 | 406.2 → 781.8 |
| dash_top_products | 2 [12,"2026-08-13 23:59:37"] | 82.3 | 59.4 | 1.4× | 34209 → 34209 | 78 → 78.3 |
| dash_top_products | 3 [197,"2026-08-12 18:45:12"] | 2 | 2.1 | 1.0× | 293 → 293 | 2 → 7.2 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order_item | 0.409 | 0.44 | 0.579 | 0.551 |

## Storage

| | before | after |
|---|---|---|
| order_items index_length (MB) | 837.0 | 1434.0 |
| idx_items_order_product (MB) | — | 597.0 (index_length after − before) |
| order_items data_length (MB) | 884.0 | 884.0 |

Plans: explain_before_*.txt / explain_after_*.txt
