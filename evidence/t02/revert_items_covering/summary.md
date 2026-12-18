# T02 — DROP idx_items_order_product on order_items

`ALTER TABLE order_items ADD INDEX fk_items_order (order_id); ALTER TABLE order_items DROP INDEX idx_items_order_product`

Why: negative result of 009 + 013: revert order_items to its T01 indexes (fk_items_order, fk_items_product).

Before: 2026-12-18T15:46:52.351Z · after: 2026-12-18T15:47:49.464Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| dash_top_products | 1 [1,"2026-08-13 23:58:21"] | 244.3 | 329.2 | 0.7× | 218985 → 218985 | 271.9 → 521.6 |
| dash_top_products | 2 [12,"2026-08-13 23:59:37"] | 40.2 | 56.7 | 0.7× | 34209 → 34209 | 41 → 56 |
| dash_top_products | 3 [197,"2026-08-12 18:45:12"] | 1.8 | 2.1 | 0.9× | 293 → 293 | 1.2 → 4.3 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order_item | 0.428 | 0.434 | 0.515 | 0.53 |

## Storage

| | before | after |
|---|---|---|
| order_items index_length (MB) | 1135.0 | 879.0 |
| change (MB) | — | -256.0 (index_length after − before) |
| order_items data_length (MB) | 884.0 | 884.0 |

Plans: explain_before_*.txt / explain_after_*.txt
