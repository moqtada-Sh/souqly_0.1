-- 005 · T02 index 2: events (store_id, customer_id, event_type, occurred_at, product_id)
--
-- For: T01-final rank 1, recently viewed (GET /api/me/recently-viewed). events (44M rows, 4.1 GB) has
-- only its PK, so every call reads all 44M rows to return 10 (25.4 s server time, measured 18 Dec).
-- Three equalities first (store, customer, event_type), then occurred_at and product_id so the statement
-- is answered from the index alone (MAX(occurred_at) GROUP BY product_id).
-- Online (ALGORITHM=INPLACE, LOCK=NONE): reads and writes on events continue during the build; the few
-- concurrent inserts are kept in the online log (innodb_online_alter_log_max_size = 128 MB).
-- Size estimate: 44M entries × ~45 B ≈ 2.0–2.6 GB, plus temporary sort files of a similar size during the
-- build. Build time estimate: 3–8 min (reads the 4.1 GB table once, sorts 44M entries).
-- T06 rebuilds events as a partitioned copy later; this index is carried into that copy.
-- Sort files: /tmp on the server is a 3.8 GB tmpfs (RAM), too small for this build. InnoDB writes them to
-- innodb_tmpdir instead, set for THIS session only: /var/lib/mysql-files (on /dev/sda1, 120 GB free, owned by
-- mysql, = @@secure_file_priv, allowed by the AppArmor profile). If the SET fails, the migration stops before
-- the ALTER; the SELECT puts the value in the migration log.
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE events ADD INDEX idx_events_store_customer (store_id, customer_id, event_type, occurred_at, product_id), ALGORITHM=INPLACE, LOCK=NONE;
