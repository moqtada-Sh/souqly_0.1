# Merchant fulfils the real demo order (store 201), through the UI

Run 2026-12-18T21:32:05.721Z · merchant201 · production build (vite preview) · backend on the dev machine, MySQL through the SSH tunnel.

- Order `S201-00000001` (kept by the checkout-201 run): `paid` → `fulfilled`.
- The sheet showed exactly the moves in `allowed` for paid: fulfilled, cancelled, refunded; after the move: shipped, refunded.
- PATCH answer: `{"from":"paid","to":"fulfilled","restocked":0}` · Server-Timing `db;dur=520.8;desc="5 queries", app;dur=10.6, total;dur=531.3`.
- Unchanged: 1 order(s), numbers ["S201-00000001"], next_seq 2, payments {"captured":1}, stock of every demo product.
- Screenshots: evidence/frontend/screenshots/f3/{orders-before,order-sheet-before,order-sheet-after,orders-after}/.
