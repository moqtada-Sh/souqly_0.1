# X1 checkout driver · 2026-12-28T02:03:33.017Z · http://127.0.0.1:4100 · rehearsal_stop_freeze

3 shoppers of store 201, 14 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 51 (orders S201-00000152 … S201-00000202), duplicates among them: 0
- 503 answers: 12 (codes: STORE_MIGRATING; Retry-After present on 0/12)
- first 503 2026-12-28T02:03:36.778Z, last 503 2026-12-28T02:03:39.867Z, first success after it 2026-12-28T02:03:40.903Z (S201-00000170)
- longest time without a successful checkout (any shopper): 4650 ms, from 2026-12-28T02:03:36.253Z
- checkout latency (successes): p50 26 ms, p95 49 ms, max 55 ms
