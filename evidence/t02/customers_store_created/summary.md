# T02 — idx_customers_store_created on customers

`ALTER TABLE customers ADD INDEX idx_customers_store_created (store_id, created_at), ALGORITHM=INPLACE, LOCK=NONE`

Why: rank 10 (merchant customers): newest 50 read in index order, no filesort.

Before: 2026-12-18T14:52:50.047Z · after: 2026-12-18T15:17:13.824Z · build time: see evidence/schema/migrate_up_*.txt

## Query time (server time, median of warm runs; cold = first run)

| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |
|---|---|---|---|---|---|---|
| merchant_customers | 1 [1] | 345.1 | 1 | 345.1× | 180050 → 50 | 965 → 9 |
| merchant_customers | 2 [12] | 65.2 | 0.9 | 72.4× | 27908 → 50 | 160.6 → 6.8 |
| merchant_customers | 3 [197] | 1.5 | 0.8 | 1.9× | 297 → 50 | 3.2 → 1.8 |

## Write cost (100 ops each, one transaction on the demo store, rolled back)

| write | before median ms | after median ms | before p95 | after p95 |
|---|---|---|---|---|
| insert_customer | 0.463 | 0.446 | 0.571 | 0.56 |

## Storage

| | before | after |
|---|---|---|
| customers index_length (MB) | 115.0 | 152.6 |
| idx_customers_store_created (MB) | — | 37.6 (index_length after − before) |
| customers data_length (MB) | 170.7 | 170.7 |

Plans: explain_before_*.txt / explain_after_*.txt
