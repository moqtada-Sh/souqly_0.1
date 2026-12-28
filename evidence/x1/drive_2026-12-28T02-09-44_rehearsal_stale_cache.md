# X1 checkout driver · 2026-12-28T02:09:44.577Z · http://127.0.0.1:4100 · rehearsal_stale_cache

3 shoppers of store 201, 25 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 102 (orders S201-00000032 … S201-00000133), duplicates among them: 0
- 503 answers: 9 (codes: STORE_MIGRATING; Retry-After present on 0/9)
- first 503 2026-12-28T02:09:49.922Z, last 503 2026-12-28T02:09:52.111Z, first success after it 2026-12-28T02:09:53.165Z (S201-00000059)
- longest time without a successful checkout (any shopper): 3730 ms, from 2026-12-28T02:09:49.435Z
- checkout latency (successes): p50 41 ms, p95 174 ms, max 233 ms
