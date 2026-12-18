-- 006 · T02 index 3: events (store_id, occurred_at, event_type)
--
-- For: T01-final rank 2, the merchant funnel (GET /api/merchant/dashboard/funnel): last 7 days of one store,
-- GROUP BY event_type. Before T02 it scanned all 44M rows (≈ 14–20 s). Since 005 it reads every event of the
-- store through the store_id prefix of idx_events_store_customer: store 1 = 5.28M entries to keep 64,681
-- (955 ms, measured 18 Dec). With occurred_at second, only the 7-day window is read; event_type last makes
-- it covering.
-- Same build setup as 005: sort files on disk via a session innodb_tmpdir (/tmp is a 3.8 GB tmpfs).
-- Size estimate: 44M entries × ~27 B ≈ 1.2–1.5 GB. Build time estimate: about 1 min (005 took 64.8 s).
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE events ADD INDEX idx_events_store_occurred (store_id, occurred_at, event_type), ALGORITHM=INPLACE, LOCK=NONE;
