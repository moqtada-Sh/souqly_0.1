# T02 index 7 — notes (idx_customers_store_created)
- **Definition:** `(store_id, created_at)`. Migration 010, build **2.4 s**, +37.6 MB.
- **Plan after:** `Index lookup on customers using idx_customers_store_created (store_id=1) (reverse)`. 50 rows, no filesort.
- **Store 1:** 345 → 1.0 ms (345×; cold 965 → 9 ms), rows examined 180,050 → 50.
