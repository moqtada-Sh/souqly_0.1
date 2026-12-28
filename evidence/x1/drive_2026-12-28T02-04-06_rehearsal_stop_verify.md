# X1 checkout driver · 2026-12-28T02:04:06.930Z · http://127.0.0.1:4100 · rehearsal_stop_verify

3 shoppers of store 201, 14 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 48 (orders S201-00000251 … S201-00000298), duplicates among them: 0
- 503 answers: 15 (codes: STORE_MIGRATING; Retry-After present on 0/15)
- first 503 2026-12-28T02:04:10.474Z, last 503 2026-12-28T02:04:14.569Z, first success after it 2026-12-28T02:04:15.636Z (S201-00000269)
- longest time without a successful checkout (any shopper): 5659 ms, from 2026-12-28T02:04:09.977Z
- checkout latency (successes): p50 26 ms, p95 43 ms, max 47 ms
