# X1 checkout driver · 2026-12-28T02:03:16.087Z · http://127.0.0.1:4100 · rehearsal_stop_copy

3 shoppers of store 201, 14 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 75 (orders S201-00000077 … S201-00000151), duplicates among them: 0
- 503 answers: 0 (codes: -; Retry-After present on 0/0)
- first 503 -, last 503 -, first success after it - (-)
- longest time without a successful checkout (any shopper): 562 ms, from 2026-12-28T02:03:29.183Z
- checkout latency (successes): p50 23 ms, p95 38 ms, max 130 ms
