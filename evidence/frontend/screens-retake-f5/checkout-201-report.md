# Real checkout on the demo store (201), through the UI

Run 2026-12-19T01:59:09.642Z · demo shopper of store 201 · production build in demo mode (`npm run build:demo`, vite preview) · backend on the dev machine, MySQL through the SSH tunnel.
States read with `backend/scripts/demo-state.ts` (SELECTs bounded by `store_id = 201`); the raw JSON of each state is next to this file.

| state | orders | next_seq | gap-free | payments | stock lamp / notebook / last units | store events since S0 |
|---|---|---|---|---|---|---|
| S0 before | 1 | 2 | yes | {"captured":1} | 99 / 98 / 5 | {} |
| S1 after_cart | 1 | 2 | yes | {"captured":1} | 99 / 98 / 5 | {"product_view":4,"add_to_cart":3} |
| S2 after_409 | 1 | 2 | yes | {"captured":1} | 99 / 98 / 5 | {"product_view":4,"add_to_cart":4} |
| S3 after_decline | 1 | 2 | yes | {"captured":1} | 99 / 98 / 5 | {"product_view":4,"add_to_cart":4,"remove_from_cart":1} |
| S4 after_success | 2 | 3 | yes | {"captured":2} | 98 / 96 / 5 | {"product_view":4,"add_to_cart":4,"remove_from_cart":1,"order_placed":1} |
| S5 after_replay | 2 | 3 | yes | {"captured":2} | 98 / 96 / 5 | {"product_view":4,"add_to_cart":4,"remove_from_cart":1,"order_placed":1} |

## Checks

- 409 (Last Units raised to 6 with 5 in stock, after the review page was open): S2 = S0 for orders, numbers, next_seq, payments, stock → no trace.
- 402 (simulated decline): S3 = S0 → no trace; the cart was unchanged.
- Success: exactly one order `S201-00000002` (total 45.40), one captured payment, stock DEMO-0007 −1 and DEMO-0009 −2, every other product unchanged, next_seq +1, numbering gap-free.
- Replay with the same Idempotency-Key and body: 200, `Idempotent-Replayed: true`, same order number; S5 = S4.
- Events in the store since S0 are listed per state: product_view from the product pages, add_to_cart / remove_from_cart from the cart (the raise to 6 before the 409 is an add_to_cart, removing Last Units a remove_from_cart), order_placed from the one order. The 409 and the decline themselves add no event.
- The order is kept on purpose (no cleanup): F3 fulfils it as the merchant.

## Responses

- 409: {"error":{"code":"OUT_OF_STOCK","message":"Not enough stock for a product in the cart","requestId":"6176f2fa-bd85-4021-b651-9bcf95726b96","details":{"productId":60011,"requested":6,"available":5}}} · db;dur=354.1;desc="3 queries", app;dur=6, total;dur=360.1
- 402: {"error":{"code":"PAYMENT_FAILED","message":"The payment was declined. Nothing was charged and no order was created.","requestId":"1abe1e1b-4521-4a57-8a38-e6beff3cec33"}} · db;dur=410.5;desc="4 queries", app;dur=9.9, total;dur=420.3
- 201: S201-00000002 total 45.40 · db;dur=504.9;desc="5 queries", app;dur=21.9, total;dur=526.9
- replay: 200 Idempotent-Replayed=true same S201-00000002 · db;dur=429.5;desc="6 queries", app;dur=5, total;dur=434.6

Checkout POST of this run: server 526.9 ms (db 504.9 ms). p50/p95 over many runs: see measure:checkout below.
