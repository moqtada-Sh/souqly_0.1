# T02 index 2 — notes (idx_events_store_customer)

- **Definition:** `(store_id, customer_id, event_type, occurred_at, product_id)`. Migration 005, `ALGORITHM=INPLACE, LOCK=NONE`.
- **Sort files:** `/tmp` on the server is a 3.8 GB tmpfs (RAM), so the migration ran
  `SET SESSION innodb_tmpdir = '/var/lib/mysql-files'` first. That path is on /dev/sda1 (120 GB free) and equals @@secure_file_priv. The value
  was checked in the same session (`SELECT @@SESSION.innodb_tmpdir` → `/var/lib/mysql-files`, in the migration log);
  the global value stayed NULL. Setting it needs FILE: `db/schema/privileges/003` (run by the operator as root from the server copy
  `~/souqly-ops/privileges/`) is a temporary grant, **to revoke after the last T02 build** (revoked 18 Dec ~15:45 UTC).
- **Build: 64.8 s** on 44M rows / 4.1 GB (`evidence/schema/migrate_up_2026-12-18T15-05-59.txt`). The estimate was 3–8 min.
- **Progress (`stage/innodb/alter%`, `alter_005_*.txt`, polls every 5 s).**
  - InnoDB keeps one WORK_ESTIMATED of about 1.23M pages for the whole build. The stages ran on the 4 DDL worker threads.

  | stage | from → to (s after start) | ≈ duration | work |
  |---|---|---|---|
  | read PK and internal sort | 0 → ~12 | ~12 s | 0 → 44.8 % |
  | merge sort | ~12 → ~27 | ~15 s | 47.5 → 60.7 % |
  | insert (B-tree build) | ~27 → ~60 | ~33 s | 65.4 → 87.6 % |
  | flush, log apply, end | ~60 → 64.8 | < 5 s | → 100 % |

  - The worker threads' `events_stages_history` rows are discarded when the threads end. So durations come from the polls
    (± 5 s); the watcher now polls every 2 s and prints this timeline itself.
- **Query:** recently_viewed went from 25.4 s to 0.7 ms (store 10 and store 1), and rows examined from 44,000,002 to 53 / 27.
  - The plan is `Covering index lookup on events using idx_events_store_customer (store_id, customer_id, event_type)`.
  - The temp table and sort now handle 33 rows.
- **Storage:** +1,792 MB (index_length 0 → 1,792 MB; `ANALYZE TABLE events` first).
- **Write cost:** event insert median went from 0.383 to 0.452 ms (+18 %), its first secondary index.
