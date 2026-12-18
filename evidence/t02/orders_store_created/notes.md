# T02 index 1 — notes (idx_orders_store_created)

- **Definition:** `(store_id, created_at, status, total)`. This changes the proposed `(store_id, created_at, total)`: with `status`
  inside the index, dash_kpis checks `status NOT IN ('cancelled','refunded')` without reading the row.
- **Build:** migration 004, `ALGORITHM=INPLACE, LOCK=NONE`, **7.2 s** on 5.7M rows
  (`evidence/schema/migrate_up_2026-12-18T14-40-32.txt`). Reads and writes on `orders` were not blocked.
- **Covering check (`explain_after_*.txt`):** all four dashboard statements now start with
  `Covering index range scan on orders using idx_orders_store_created over (store_id = 1 AND '…' <= created_at)`.
  - dash_kpis and dash_daily_sales read nothing else from `orders`.
  - payment_mix and top_products still look up `payments`, and `order_items` and `products`, per order.
  - For top_products, after this index the remaining cost is `fk_items_order`: 37,665 lookups for store 1. That is candidate 6
    (`order_items` covering).
- **Rows examined, store 1:** 719,310 → 37,665 (only the 30-day window).
- **Storage:** +204.9 MB. That is `index_length` after − before, and both were read after `ANALYZE TABLE orders` (statistics only).
  The estimate was 170–250 MB.
- **Write cost:** median +2 % (insert), +9 % (status update), +11 % (total update); all below 0.6 ms server time.
  `status` and `total` are in the index, so updating them now also moves an index entry.
- **Measurement:** server time from `performance_schema.events_statements_history`. One cold run, then 5 warm runs; the median
  is reported. Cold and warm are close, because the buffer pool (4 GB) already holds `orders` (0.7 GB).
