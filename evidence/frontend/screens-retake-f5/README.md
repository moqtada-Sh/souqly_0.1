# F5 screenshot retake on store 201 (19 Dec 2026, ~01:58–02:00 UTC)

The checkout and merchant-edit screenshots (screenshots/f2/cart*, checkout-*, success-*; screenshots/f3/product-new*,
products-edited, products-with-new) come from the write suites, so retaking them on the final build meant writing again:

1. `backend/scripts/demo-state.ts` → state_0_before.json; `demo-snapshot.ts save` → snapshot.json
2. `checkout-201` (real checkout: 409, decline, success, replay) → S201-00000002 paid (state_1_after_checkout.json).
   Its report: checkout-201-report.md (this run). The original F2 report in ../checkout-201/ is kept as it was.
3. `demo-snapshot.ts restore` (restoreDemo + assertGapFree) → state_2_after_restore.json, equal to state 0 (event ids aside)
4. `merchant-edits-201` (restores itself) → state_3_after_edits_restore.json, equal to state 0; its report:
   merchant-edits-201-report.md.

End state: 1 order, S201-00000001 fulfilled, next_seq 2, gap-free, 1 captured payment, 12 products.
Not retaken: screenshots/f3/orders-before|after and order-sheet-before|after. They record the first real fulfil (F3);
merchant-201 targets the first order, which is already fulfilled. The fulfil step on the final build is in
journey-201 (screenshots/f5/journey/en-merchant-fulfilled.png).
