-- 009 · T02 index 6: order_items (order_id, product_id, quantity, line_total)
--
-- For: T01-final rank 3, second half (dashboard top products). After 004 the orders side is a covering
-- range; the rest is one fk_items_order lookup per order plus a row read for product_id, quantity and
-- line_total (store 1: 37,665 orders → 218,985 rows examined, 364 ms). Covering: the items are read
-- from the index only.
-- fk_items_order (order_id) keeps serving the FK; dropping it as redundant is a separate, later decision.
-- Size estimate: 13.2M × ~38 B ≈ 500–650 MB. Build estimate: ~20–30 s.
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE order_items ADD INDEX idx_items_order_product (order_id, product_id, quantity, line_total), ALGORITHM=INPLACE, LOCK=NONE;
