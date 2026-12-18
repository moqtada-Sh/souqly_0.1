# T02 — idx_events_store_occurred on events

`ALTER TABLE events ADD INDEX idx_events_store_occurred (store_id, occurred_at, event_type), ALGORITHM=INPLACE, LOCK=NONE`

Why: rank 2 (funnel): range on occurred_at inside the store, covering.

Before: 2026-12-18T15:06:59.603Z · after: 2026-12-18T15:10:36.077Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| dash_funnel | 1 [1,"2026-09-05 23:58:21"] | 954.9 | 39.5 | 24.2× | 5277466 → 64681 | 974.4 → 70.4 |
| dash_funnel | 2 [12,"2026-09-05 23:59:37"] | 173.8 | 16.3 | 10.7× | 821682 → 10351 | 277.7 → 16 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_event | 0.438 | 0.452 | 0.533 | 0.555 |

## Storage

| | before | after |
|---|---|---|
| events index_length (MB) | 1792.0 | 3029.0 |
| idx_events_store_occurred (MB) | — | 1237.0 (index_length after − before) |
| events data_length (MB) | 4254.0 | 4254.0 |

Plans: explain_before_*.txt / explain_after_*.txt
