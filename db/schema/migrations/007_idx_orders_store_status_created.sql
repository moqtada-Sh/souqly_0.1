-- 007 · T02 index 4: orders (store_id, status, created_at)
--
-- For: T01-final rank 7, merchant orders by status, newest 50 (GET /api/merchant/orders?status=).
-- Today: fk_orders_store (store_id) reads every order of the store, filters status, then filesorts:
-- store 1 = 719,360 rows read and a sort of the 'paid' ones for 50 returned (992 ms, measured 18 Dec).
-- Equalities first (store_id, status), then the sort column: the newest 50 are read backwards from the
-- index, with no filesort. InnoDB appends the PK, so the tie-breaker ORDER BY created_at DESC, id DESC is free.
-- Size estimate: 5.7M × ~30 B ≈ 170–250 MB. Build estimate: ~10 s (004 took 7.2 s).
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE orders ADD INDEX idx_orders_store_status_created (store_id, status, created_at), ALGORITHM=INPLACE, LOCK=NONE;
