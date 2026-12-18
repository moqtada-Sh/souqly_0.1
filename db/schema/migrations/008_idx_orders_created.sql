-- 008 · T02 index 5: orders (created_at, total)
--
-- For: T01-final rank 8, the platform admin daily GMV report (GET /api/admin/reports/daily): all tenants,
-- last 30 days. It filters on date only, so today it is a full scan of 6M orders (925 ms, cold 2.2 s).
-- Platform-wide on purpose (T03: admin reports are the only statements without store_id). created_at
-- first gives the 30-day range; total makes it covering.
-- Size estimate: 5.7M × ~28 B ≈ 160–230 MB. Build estimate: ~10 s.
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE orders ADD INDEX idx_orders_created (created_at, total), ALGORITHM=INPLACE, LOCK=NONE;
