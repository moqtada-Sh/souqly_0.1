-- 016 · T06: the two T02 indexes of events (005, 006) on the partitioned copy, after the data copy.
-- Same definitions; on a partitioned table each partition gets its own local index tree.
-- Sort files on disk: needs the time-boxed FILE grant (privileges/003) for SET SESSION innodb_tmpdir
-- (/tmp is a 3.8 GB tmpfs); the owner grants right before and revokes right after (evidence/schema/).
-- One ALTER builds both (the table is read once). Estimate: ~2 min (005: 65 s, 006: 45 s on the same rows).
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE events_p
  ADD INDEX idx_events_store_customer (store_id, customer_id, event_type, occurred_at, product_id),
  ADD INDEX idx_events_store_occurred (store_id, occurred_at, event_type),
  ALGORITHM=INPLACE, LOCK=NONE;
