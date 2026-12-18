# T02 — idx_events_store_customer on events

`ALTER TABLE events ADD INDEX idx_events_store_customer (store_id, customer_id, event_type, occurred_at, product_id), ALGORITHM=INPLACE, LOCK=NONE`

Why: rank 1 (recently viewed): three equalities, then covering.

Before: 2026-12-18T14:42:11.138Z · after: 2026-12-18T15:06:33.846Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| recently_viewed | 1 [10,585450] | 25384.7 | 0.7 | 36263.9× | 44000002 → 53 | 23717.9 → 1.1 |
| recently_viewed | 2 [1,65343] | 25110.1 | 0.7 | 35871.6× | 44000002 → 27 | 24460.7 → 0.5 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_event | 0.383 | 0.452 | 0.485 | 0.564 |

## Storage

| | before | after |
|---|---|---|
| events index_length (MB) | 0.0 | 1792.0 |
| idx_events_store_customer (MB) | — | 1792.0 (index_length after − before) |
| events data_length (MB) | 4254.0 | 4254.0 |

Plans: explain_before_*.txt / explain_after_*.txt
