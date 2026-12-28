# X1 checkout driver · 2026-12-28T02:04:32.060Z · http://127.0.0.1:4100 · rehearsal_move

3 shoppers of store 201, 25 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 135 (orders S201-00000299 … S201-00000433), duplicates among them: 0
- 503 answers: 0 (codes: -; Retry-After present on 0/0)
- first 503 -, last 503 -, first success after it - (-)
- longest time without a successful checkout (any shopper): 582 ms, from 2026-12-28T02:04:46.683Z
- checkout latency (successes): p50 22 ms, p95 41 ms, max 51 ms
