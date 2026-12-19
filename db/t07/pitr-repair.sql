-- T07 PITR drill, step 9: repair production from the recovered copy (demo store 201 only).
-- Run as MySQL root on the server, ONLY after shopdb_pitr was checked (original prices, orders 5-7 present):
--   sudo mysql --table < /tmp/pitr-repair.sql
-- One transaction. It commits only if exactly 12 rows changed: otherwise the guard statement below fails, the
-- mysql client stops at that error (no --force), the connection closes and InnoDB rolls the transaction back.
-- Written to the binlog on purpose: it is a real production change (unlike the restore, which used sql_log_bin=0).
START TRANSACTION;

-- before: every demo product, its current (wrong) price and the recovered one; locks the 12 rows
SELECT p.id, p.sku, p.price AS price_now, f.price AS price_recovered
  FROM shopdb_full.products p
  JOIN shopdb_pitr.products f ON f.id = p.id AND f.store_id = 201
 WHERE p.store_id = 201
 ORDER BY p.id
   FOR UPDATE;

UPDATE shopdb_full.products p
  JOIN shopdb_pitr.products f ON f.id = p.id AND f.store_id = 201
   SET p.price = f.price
 WHERE p.store_id = 201
   AND p.price = 0;
SET @changed = ROW_COUNT();
SELECT @changed AS rows_changed;

-- guard: anything but 12 raises "Subquery returns more than 1 row" -> no COMMIT
SELECT IF(@changed = 12, 'OK: 12 rows, committing', (SELECT 1 UNION ALL SELECT 2)) AS guard;

COMMIT;

-- after (outside the transaction): production prices of store 201
SELECT id, sku, price FROM shopdb_full.products WHERE store_id = 201 ORDER BY id;
