-- 010 · T02 index 7: customers (store_id, created_at)
--
-- For: T01-final rank 10, merchant customers, newest 50 (GET /api/merchant/customers). The only store_id
-- index today is uq_customers_store_email (ordered by email), so all customers of the store are read and
-- filesorted: store 1 = 180,050 rows for 50 (345 ms warm, 965 ms cold). With created_at second the newest
-- 50 are read backwards from the index; the appended PK serves the id DESC tie-breaker.
-- Size estimate: 1.49M × ~23 B ≈ 40–60 MB. Build estimate: a few seconds.
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE customers ADD INDEX idx_customers_store_created (store_id, created_at), ALGORITHM=INPLACE, LOCK=NONE;
