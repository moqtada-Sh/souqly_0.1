-- Undo 013: rebuild fk_items_order (~20 s, online).
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
ALTER TABLE order_items ADD INDEX fk_items_order (order_id), ALGORITHM=INPLACE, LOCK=NONE;
