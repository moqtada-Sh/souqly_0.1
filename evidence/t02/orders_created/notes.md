# T02 index 5 — notes (idx_orders_created)
- **Definition:** `(created_at, total)`. Migration 008, build **7.2 s**, **+162.7 MB**.
  - "Before" was read before index 007 existed, so its storage was replaced by 007's after-state (see `storageNote` in before.json).
  - The write comparison spans 007 + 008.
- **Plan after:** `Covering index range scan on orders using idx_orders_created over ('2026-08-13' <= created_at)`.
- **Result:** admin daily GMV went 925 → 127 ms (cold 2.2 s → 0.27 s), rows examined 6.0M → 325K.
  - The rest is the GROUP BY DATE over the 325K orders of 30 days. No index removes that; a daily summary table would.
