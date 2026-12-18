-- 012 · T02: replace fk_orders_store (store_id) with idx_orders_store_newest (store_id, created_at)
--
-- fk_orders_store is the index MySQL created for the FK orders.store_id → stores.id. After T02, five indexes
-- start with store_id, so the FK no longer needs it (the FK constraint itself stays; SHOW CREATE TABLE is
-- checked after the run).
-- The one statement no T02 index serves: GET /api/merchant/orders WITHOUT a status,
--   WHERE store_id = ? ORDER BY created_at DESC, id DESC LIMIT 50
-- (store 12: 3.66 s, filesort of all 111,995 orders; idx_orders_store_created has status, total between
-- created_at and the PK, so it cannot give the id tie-break order). (store_id, created_at) + the PK that
-- InnoDB appends gives exactly (store_id, created_at, id): the newest 50 are read backwards.
-- The store anchor (merchant.STORE_ANCHOR) used fk_orders_store; it is now MAX(created_at) (backend change).
-- Same number of indexes on orders, so write cost should not change. Size: −~148 MB + ~158 MB.
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE orders DROP INDEX fk_orders_store, ADD INDEX idx_orders_store_newest (store_id, created_at), ALGORITHM=INPLACE, LOCK=NONE;
