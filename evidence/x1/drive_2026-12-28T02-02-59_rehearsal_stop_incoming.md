# X1 checkout driver · 2026-12-28T02:02:59.234Z · http://127.0.0.1:4100 · rehearsal_stop_incoming

3 shoppers of store 201, 14 s. Every checkout retried with the same Idempotency-Key after a 503.

- checkouts that succeeded: 75 (orders S201-00000002 … S201-00000076), duplicates among them: 0
- 503 answers: 0 (codes: -; Retry-After present on 0/0)
- first 503 -, last 503 -, first success after it - (-)
- longest time without a successful checkout (any shopper): 575 ms, from 2026-12-28T02:03:05.087Z
- checkout latency (successes): p50 23 ms, p95 40 ms, max 52 ms
