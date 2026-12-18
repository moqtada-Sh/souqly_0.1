-- 011 · T02: UNIQUE orders (store_id, order_number)
--
-- Integrity key (T03 rule 2): an order number is unique inside its store. Checkout already hands out
-- gap-free numbers from store_order_seq (migration 002); this makes the database refuse a duplicate.
-- Duplicate check 18 Dec: GROUP BY store_id, order_number HAVING COUNT(*) > 1 over 5.7M orders = 0 rows
-- (31 s), and every number matches S<3-digit store>-<8-digit seq> of its own store.
-- Online: InnoDB checks uniqueness during the build; a concurrent duplicate insert would make the ALTER fail
-- (nothing changes), not corrupt data.
-- Size estimate: 5.7M × ~37 B ≈ 200 MB. Build estimate: ~10 s.
SET SESSION innodb_tmpdir = '/var/lib/mysql-files';
SELECT @@SESSION.innodb_tmpdir AS innodb_tmpdir;
ALTER TABLE orders ADD UNIQUE INDEX uq_orders_store_number (store_id, order_number), ALGORITHM=INPLACE, LOCK=NONE;
