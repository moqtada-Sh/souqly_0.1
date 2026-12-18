-- 015 · T06: create events_p, the partitioned copy of events (empty; filled by db/t06/copy-events.js)
--
-- Partition key: occurred_at, RANGE COLUMNS, one partition per month (+ pmax for anything later).
-- Why occurred_at:
--   * every time-bounded access to events filters on it (funnel: last 7 days; recency reports), so the
--     optimizer reads only the matching months (partition pruning, shown with EXPLAIN in evidence/t06/);
--   * retention/archival becomes ALTER TABLE … DROP PARTITION (metadata, instant) instead of a 44M-row DELETE;
--   * events has no foreign keys (partitioned InnoDB tables cannot have them) and nothing references it.
-- The partition key must be part of every unique key, so the PK becomes (id, occurred_at); id stays
-- AUTO_INCREMENT (first column of the PK) and unique in practice (only the app inserts, ids from the counter).
-- Data: 2024-08-31 … 2026-09-13 (min/max per store, 18 Dec). p2024_08 holds everything before 2024-09-01;
-- months up to 2027-03 exist for the live demo store; pmax catches the rest (split it later with REORGANIZE).
-- Secondary indexes are added AFTER the copy (migration 016): one sorted build is faster than maintaining two
-- indexes during 44M inserts.
CREATE TABLE events_p (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  tenant_id int unsigned NOT NULL,
  store_id int unsigned NOT NULL,
  customer_id bigint unsigned DEFAULT NULL,
  session_id char(32) NOT NULL,
  event_type enum('page_view','product_view','search','add_to_cart','remove_from_cart','checkout_started','order_placed') NOT NULL,
  product_id bigint unsigned DEFAULT NULL,
  order_id bigint unsigned DEFAULT NULL,
  device enum('desktop','mobile','tablet','app') NOT NULL,
  country_code char(2) NOT NULL,
  properties json DEFAULT NULL,
  occurred_at datetime(3) NOT NULL,
  PRIMARY KEY (id, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
PARTITION BY RANGE COLUMNS (occurred_at) (
  PARTITION p2024_08 VALUES LESS THAN ('2024-09-01'),
  PARTITION p2024_09 VALUES LESS THAN ('2024-10-01'),
  PARTITION p2024_10 VALUES LESS THAN ('2024-11-01'),
  PARTITION p2024_11 VALUES LESS THAN ('2024-12-01'),
  PARTITION p2024_12 VALUES LESS THAN ('2025-01-01'),
  PARTITION p2025_01 VALUES LESS THAN ('2025-02-01'),
  PARTITION p2025_02 VALUES LESS THAN ('2025-03-01'),
  PARTITION p2025_03 VALUES LESS THAN ('2025-04-01'),
  PARTITION p2025_04 VALUES LESS THAN ('2025-05-01'),
  PARTITION p2025_05 VALUES LESS THAN ('2025-06-01'),
  PARTITION p2025_06 VALUES LESS THAN ('2025-07-01'),
  PARTITION p2025_07 VALUES LESS THAN ('2025-08-01'),
  PARTITION p2025_08 VALUES LESS THAN ('2025-09-01'),
  PARTITION p2025_09 VALUES LESS THAN ('2025-10-01'),
  PARTITION p2025_10 VALUES LESS THAN ('2025-11-01'),
  PARTITION p2025_11 VALUES LESS THAN ('2025-12-01'),
  PARTITION p2025_12 VALUES LESS THAN ('2026-01-01'),
  PARTITION p2026_01 VALUES LESS THAN ('2026-02-01'),
  PARTITION p2026_02 VALUES LESS THAN ('2026-03-01'),
  PARTITION p2026_03 VALUES LESS THAN ('2026-04-01'),
  PARTITION p2026_04 VALUES LESS THAN ('2026-05-01'),
  PARTITION p2026_05 VALUES LESS THAN ('2026-06-01'),
  PARTITION p2026_06 VALUES LESS THAN ('2026-07-01'),
  PARTITION p2026_07 VALUES LESS THAN ('2026-08-01'),
  PARTITION p2026_08 VALUES LESS THAN ('2026-09-01'),
  PARTITION p2026_09 VALUES LESS THAN ('2026-10-01'),
  PARTITION p2026_10 VALUES LESS THAN ('2026-11-01'),
  PARTITION p2026_11 VALUES LESS THAN ('2026-12-01'),
  PARTITION p2026_12 VALUES LESS THAN ('2027-01-01'),
  PARTITION p2027_01 VALUES LESS THAN ('2027-02-01'),
  PARTITION p2027_02 VALUES LESS THAN ('2027-03-01'),
  PARTITION p2027_03 VALUES LESS THAN ('2027-04-01'),
  PARTITION pmax VALUES LESS THAN (MAXVALUE)
);
