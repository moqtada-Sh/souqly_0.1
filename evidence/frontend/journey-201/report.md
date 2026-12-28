# Journey on store 201: buy (keyboard, LTR) → fulfil → decline (keyboard, RTL) → restore

Run 2026-12-28T04:20:58.940Z · demo build (vite build --mode demo) on vite preview · backend on the dev machine, MySQL through the SSH tunnel.
The shopper steps use the keyboard only (Tab / Shift+Tab / Enter / Space / typing); the merchant step uses the mouse.

- en: cart live region said "Cart updated: 1 item"
- 1. shopper (keyboard, en): POST /checkout → 201 S201-00000002, total 37.00 · Server-Timing `db;dur=499.5;desc="5 queries", app;dur=10.8, total;dur=510.3`
- 2. merchant201: PATCH /merchant/orders/6003098/status → 200 {"from":"paid","to":"fulfilled","restocked":0} · Server-Timing `db;dur=492.8;desc="5 queries", app;dur=2.3, total;dur=495`
- ar: cart live region said "تم تحديث السلة: منتج واحد"
- 3. shopper (keyboard, ar): POST /checkout (simulate decline) → 402 PAYMENT_FAILED · Server-Timing `db;dur=504.3;desc="5 queries", app;dur=6.9, total;dur=511.2`
   cart before = after: [{"productId":60009,"qty":1,"sku":"DEMO-0008","title":"Demo Ceramic Mug","price":"6.75","stockQty":100,"lineTotal":"6.75","problem":null}]; demo-state before = after (orders 2, next_seq 3, payments {"captured":2})

## Database (backend/scripts/demo-state.ts, store_id = 201)

| state | orders | numbers → status | next_seq | payments | lamp / mug stock | gap-free |
|---|---|---|---|---|---|---|
| 0 before | 1 | S201-00000001 fulfilled | 2 | {"captured":1} | 99 / 100 | true |
| 1 after the order | 2 | S201-00000001 fulfilled, S201-00000002 paid | 3 | {"captured":2} | 98 / 100 | true |
| 2 after fulfil | 2 | S201-00000001 fulfilled, S201-00000002 fulfilled | 3 | {"captured":2} | 98 / 100 | true |
| 3 after the decline | 2 | S201-00000001 fulfilled, S201-00000002 fulfilled | 3 | {"captured":2} | 98 / 100 | true |
| 4 after restore | 1 | S201-00000001 fulfilled | 2 | {"captured":1} | 99 / 100 | true |

- The decline left the database exactly as it was before the attempt (state 3 = the state right before it), and the cart the same.
- After the restore everything equals state 0: the journey's order, payment, events and stock change are gone, next_seq is back,
  numbering is gap-free (assertGapFree), and S201-00000001 is still fulfilled.

## Focus ring on the focused element (keyboard steps)

- en email input: true
- en product link: true
- en add to cart: true
- en place order: true
- ar email input: true
- ar product link: true
- ar add to cart: true
- ar place order: true

Screenshots: evidence/frontend/screenshots/f5/journey/.
