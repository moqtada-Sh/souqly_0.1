-- 014 · T02 negative result: revert 009 + 013 (order_items back to its T01 indexes)
--
-- 009 added idx_items_order_product (order_id, product_id, quantity, line_total), +597 MB; 013 dropped the
-- narrower fk_items_order so the optimizer would use it. Measured: dashboard top products unchanged (store 1:
-- 241 → 244 ms; the cost is product lookups + aggregation after index 004), net +298 MB. Decision 18 Dec: revert.
-- Done as a forward migration (not migrate down): down only undoes the LAST migration, and after 013 that
-- would be 012. The statements are the two .down.sql files, in this order, so the FK order_items.order_id is
-- always backed by an index:
--   1. 013 down: re-add fk_items_order (order_id), online.
--   2. 009 down: drop idx_items_order_product (metadata-only).
-- Sort files: FILE was revoked, so no session innodb_tmpdir; the (order_id) sort is ~0.3 GB, inside the
-- 3.8 GB /tmp tmpfs.
ALTER TABLE order_items ADD INDEX fk_items_order (order_id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE order_items DROP INDEX idx_items_order_product, ALGORITHM=INPLACE, LOCK=NONE;
