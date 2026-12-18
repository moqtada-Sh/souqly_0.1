# T02 — 013 notes (DROP fk_items_order)
- **Metadata-only drop: 126 ms**, no InnoDB alter stages. The watcher now stops by itself in that case.
- **FK:** the `fk_items_order` constraint (order_items.order_id → orders.id) is still there (SHOW CREATE TABLE after the run). It is
  backed by `idx_items_order_product (order_id, …)`.
- **Plan:** `Covering index lookup on oi using idx_items_order_product` is now chosen (0.0021 ms per order vs 0.0047).
- **But top products did not get faster** (store 1: 241 → 244 ms). The order_items lookups were ~0.1 s of it. The rest is
  90,655 product PK lookups plus aggregating them in a temporary table, and no index on order_items removes that.
- **Saved:** 299 MB of index space; order_items insert median 0.449 → 0.422 ms.
- **Net of 009 + 013** against the T01 state: +298 MB for almost no query gain. The option to revert both is in decisions.md.

## Correction (18 Dec, after the revert)
"Before 013" already used `idx_items_order_product` (plan in explain_before_dash_top_products.txt). So 241 → 244 ms compares
covering with covering. That is why 013 showed no query change; the drop itself only saved space. The real effect of the
covering index is fk_items_order ~350 ms vs covering ~242 ms for store 1. See decisions.md.
