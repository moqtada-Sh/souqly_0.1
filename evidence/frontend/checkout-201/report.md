# Real checkout on the demo store (201), through the UI

Run 2026-12-18T21:17:44.444Z · demo shopper of store 201 · production build in demo mode (`npm run build:demo`, vite preview) · backend on the dev machine, MySQL through the SSH tunnel.
States read with `backend/scripts/demo-state.ts` (SELECTs bounded by `store_id = 201`); the raw JSON of each state is next to this file.

| state | orders | next_seq | gap-free | payments | stock lamp / notebook / last units | store events since S0 |
|---|---|---|---|---|---|---|
| S0 before | 0 | 1 | yes | {} | 100 / 100 / 5 | {} |
| S1 after_cart | 0 | 1 | yes | {} | 100 / 100 / 5 | {"product_view":4,"add_to_cart":3,"remove_from_cart":2} |
| S2 after_409 | 0 | 1 | yes | {} | 100 / 100 / 5 | {"product_view":4,"add_to_cart":4,"remove_from_cart":2} |
| S3 after_decline | 0 | 1 | yes | {} | 100 / 100 / 5 | {"product_view":4,"add_to_cart":4,"remove_from_cart":3} |
| S4 after_success | 1 | 2 | yes | {"captured":1} | 99 / 98 / 5 | {"product_view":4,"add_to_cart":4,"remove_from_cart":3,"order_placed":1} |
| S5 after_replay | 1 | 2 | yes | {"captured":1} | 99 / 98 / 5 | {"product_view":4,"add_to_cart":4,"remove_from_cart":3,"order_placed":1} |

## Checks

- 409 (Last Units raised to 6 with 5 in stock, after the review page was open): S2 = S0 for orders, numbers, next_seq, payments, stock → no trace.
- 402 (simulated decline): S3 = S0 → no trace; the cart was unchanged.
- Success: exactly one order `S201-00000001` (total 45.40), one captured payment, stock DEMO-0007 −1 and DEMO-0009 −2, every other product unchanged, next_seq +1, numbering gap-free.
- Replay with the same Idempotency-Key and body: 200, `Idempotent-Replayed: true`, same order number; S5 = S4.
- Events in the store since S0 are listed per state: product_view from the product pages, add_to_cart / remove_from_cart from the cart (the raise to 6 before the 409 is an add_to_cart, removing Last Units a remove_from_cart), order_placed from the one order. The 409 and the decline themselves add no event.
- The order is kept on purpose (no cleanup): F3 fulfils it as the merchant.

## Responses

- 409: {"error":{"code":"OUT_OF_STOCK","message":"Not enough stock for a product in the cart","requestId":"136256c8-1072-4544-8057-22cd55b1f0e9","details":{"productId":60011,"requested":6,"available":5}}} · db;dur=299.7;desc="3 queries", app;dur=5.2, total;dur=304.8
- 402: {"error":{"code":"PAYMENT_FAILED","message":"The payment was declined. Nothing was charged and no order was created.","requestId":"7181ed4b-5183-4f5f-9e4a-fb8bcef91a0d"}} · db;dur=411.2;desc="4 queries", app;dur=7.3, total;dur=418.5
- 201: S201-00000001 total 45.40 · db;dur=509.8;desc="5 queries", app;dur=9.7, total;dur=519.5
- replay: 200 Idempotent-Replayed=true same S201-00000001 · db;dur=402.4;desc="6 queries", app;dur=4.7, total;dur=407.1

Checkout POST of this run: server 519.5 ms (db 509.8 ms). p50/p95 over many runs: see measure:checkout below.

## Checkout latency, p50 / p95 (target 1 s)

`npm run measure:checkout -- 20` on store 201 right after this run (shopper3, 3-line cart, card, 20 checkouts after one warm-up;
it removes its own 21 orders with `restoreDemo`, which keeps `S201-00000001` because only rows with id > its snapshot go).
Raw file: `evidence/perf/checkout_2026-12-18T21-18-27.txt`.

```
# Checkout latency — 2026-12-18T21:18:24.941Z — demo store 201, 20 checkouts (3 lines, card)
Client → API in process (supertest) → MySQL through the SSH tunnel; 5 database round trips per checkout.

              p50       p95       max   (ms)
request     517.3     539.2     552.3
db part     505.5     515.1     524.2

target p95 < 1000 ms: MET
cleanup: {"orders":0,"order_items":0,"payments":0,"events":0,"idempotency_keys":0} rows left in the demo store
```

State after the measurement: 1 order (`S201-00000001`), next_seq 2, gap-free, 1 captured payment, stock DEMO-0007 99 / DEMO-0009 98.
The UI checkout of this run (519.5 ms server) sits at the measured p50.

## Notes

- Two earlier attempts of this suite stopped on test selectors before any order existed (one at the review step, one at the
  decline switch after a real 409); they added only cart/product_view events. The second one's 409 check (S2 = S0) passed too.
- `restoreDemo` and order numbers: see docs/transactions.md ("Demo cleanup and gap-free numbers").
