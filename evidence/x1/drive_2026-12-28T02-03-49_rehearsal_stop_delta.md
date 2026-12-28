# X1 checkout driver · 2026-12-28T02:03:49.912Z · http://127.0.0.1:4100 · rehearsal_stop_delta

3 shoppers of store 201, 14 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 48 (orders S201-00000203 … S201-00000250), duplicates among them: 0
- 503 answers: 15 (codes: STORE_MIGRATING; Retry-After present on 0/15)
- first 503 2026-12-28T02:03:53.377Z, last 503 2026-12-28T02:03:57.543Z, first success after it 2026-12-28T02:03:58.689Z (S201-00000221)
- longest time without a successful checkout (any shopper): 5793 ms, from 2026-12-28T02:03:52.896Z
- checkout latency (successes): p50 23 ms, p95 75 ms, max 98 ms
