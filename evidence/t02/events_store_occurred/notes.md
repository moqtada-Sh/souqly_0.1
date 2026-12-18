# T02 index 3 — notes (idx_events_store_occurred)

- **Definition:** `(store_id, occurred_at, event_type)`. Migration 006, `ALGORITHM=INPLACE, LOCK=NONE`, sort files in the session
  `innodb_tmpdir = /var/lib/mysql-files` (checked in the migration log).
- **Build: 45.4 s** on 44M rows (`evidence/schema/migrate_up_2026-12-18T15-10-32.txt`).
- **Stage timeline** (`alter_006_*.txt`, polls every 2 s, ± 2 s):
  - read PK and internal sort: 0 → ~10.6 s. The stage row of the coordinating thread stays open until the end; the read itself ends when the merge sort starts.
  - merge sort: ~10.6 → ~21 s.
  - insert (B-tree build): ~23 → ~44 s.
  - flush, log apply, end: < 2 s.
- **"Before" was measured after index 2 (005):** the funnel no longer scanned 44M rows (≈ 14–20 s in T01-final). It used the store_id
  prefix of idx_events_store_customer, reading 5.28M entries of store 1 to keep 64,681 (955 ms).
- **After:** 39.5 ms for store 1 (24×) and 16.3 ms for store 12 (11×). The plan is `Covering index range scan on events using
  idx_events_store_occurred over (store_id = 1 AND '…' <= occurred_at)`, and it reads only the 7-day window.
- **Storage:** +1,237 MB. **Write cost:** event insert median went from 0.438 to 0.452 ms.
- **T06 note:** the funnel no longer needs partition pruning to be fast. Monthly partitions remain the retention tool
  (`DROP PARTITION`).
