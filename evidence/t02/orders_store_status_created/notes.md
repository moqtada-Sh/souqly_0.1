# T02 index 4 — notes (idx_orders_store_status_created)
- **Definition:** `(store_id, status, created_at)`. Migration 007, build **7.8 s**, +155.8 MB.
- **Plan after:** `Index lookup on orders using idx_orders_store_status_created (store_id=1, status='paid') (reverse)`. It reads 50 entries
  backwards and has no filesort. The PK appended by InnoDB serves the `id DESC` tie-breaker.
- **Store 1:** 992 → 1.6 ms (620×), rows examined 719,360 → 50. Write cost is within noise (status update +0.03 ms median).
