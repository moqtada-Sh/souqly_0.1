# T02 — DROP fk_items_order on order_items

`ALTER TABLE order_items DROP INDEX fk_items_order, ALGORITHM=INPLACE, LOCK=NONE`

Why: redundant: idx_items_order_product starts with order_id, so it keeps serving the FK and becomes the only order_id index (covering for top products).

Before: 2026-12-18T15:23:47.351Z · after: 2026-12-18T15:39:34.815Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| dash_top_products | 1 [1,"2026-08-13 23:58:21"] | 241.1 | 244.3 | 1.0× | 218985 → 218985 | 288.2 → 271.5 |
| dash_top_products | 2 [12,"2026-08-13 23:59:37"] | 55.6 | 41.4 | 1.3× | 34209 → 34209 | 40.2 → 44.2 |
| dash_top_products | 3 [197,"2026-08-12 18:45:12"] | 1.7 | 1.7 | 1.0× | 293 → 293 | 2.2 → 0.9 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_order_item | 0.449 | 0.422 | 0.556 | 0.556 |

## Storage

| | before | after |
|---|---|---|
| order_items index_length (MB) | 1434.0 | 1135.0 |
| change (MB) | — | -299.0 (index_length after − before) |
| order_items data_length (MB) | 884.0 | 884.0 |

Plans: explain_before_*.txt / explain_after_*.txt
