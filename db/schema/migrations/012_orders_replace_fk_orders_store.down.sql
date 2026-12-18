-- Undo 012: put fk_orders_store back, drop the replacement.
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
ALTER TABLE orders ADD INDEX fk_orders_store (store_id), DROP INDEX idx_orders_store_newest, ALGORITHM=INPLACE, LOCK=NONE;
