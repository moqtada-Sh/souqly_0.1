# T02 index 6 — notes (idx_items_order_product)
- **Definition:** `(order_id, product_id, quantity, line_total)`. Migration 009, build **17.5 s**, +597 MB.
- **Result as built: no gain (1.0×).** The optimizer keeps `fk_items_order`. Its cost model scores the wider covering index higher
  (1.01 vs 0.599 per lookup).
- **Forced, both warm:** 0.0023 vs 0.0047 ms per order lookup, about −90 ms of ~350 ms for store 1.
  - The gain is small because the items of one order were inserted together and sit next to each other in the clustered index.
- **Next step: drop the now-redundant `fk_items_order`.** `idx_items_order_product` starts with `order_id`, so the FK stays covered
  and the optimizer gets only the covering index. Proposed as migration 013.

## Correction (18 Dec, after the revert)
The "1.0×" above holds only for the moment it was measured: the plan still used `fk_items_order`. By the next
run (013 before, both indexes present) the optimizer had switched to the covering index. Each phase starts with an ANALYZE TABLE that
re-samples statistics; the likely cause is close cost estimates, which is not proven (plan in `drop_fk_items_order/explain_before_*`). See decisions.md, "009 + 013 — correction".
