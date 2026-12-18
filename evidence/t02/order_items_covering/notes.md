# T02 index 6 — notes (idx_items_order_product)
- **Definition:** `(order_id, product_id, quantity, line_total)`. Migration 009, build **17.5 s**, +597 MB.
- **Result as built: no gain (1.0×).** The optimizer keeps `fk_items_order`. Its cost model scores the wider covering index higher
  (1.01 vs 0.599 per lookup).
- **Forced, both warm:** 0.0023 vs 0.0047 ms per order lookup, about −90 ms of ~350 ms for store 1.
  - The gain is small because the items of one order were inserted together and sit next to each other in the clustered index.
- **Next step: drop the now-redundant `fk_items_order`.** `idx_items_order_product` starts with `order_id`, so the FK stays covered
  and the optimizer gets only the covering index. Proposed as migration 013.
