# X1 checkout driver · 2026-12-28T02:19:46.513Z · http://127.0.0.1:4100 · rehearsal_retry_after

3 shoppers of store 201, 20 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 90 (orders S201-00000002 … S201-00000091), duplicates among them: 0
- 503 answers: 9 (codes: STORE_MIGRATING; Retry-After present on 9/9)
- first 503 2026-12-28T02:19:51.239Z, last 503 2026-12-28T02:19:53.302Z, first success after it 2026-12-28T02:19:54.373Z (S201-00000026)
- longest time without a successful checkout (any shopper): 3649 ms, from 2026-12-28T02:19:50.724Z
- checkout latency (successes): p50 24 ms, p95 43 ms, max 83 ms
