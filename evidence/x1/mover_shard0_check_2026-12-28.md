# X1 · souqly_mover on shard 0 (13306): reads, no writes outside the fence/directory, TLS only

Run 2026-12-28T01:51:49Z by a scratch check (mysql2, TLS). Grants (from Moqtada, SHOW GRANTS): USAGE ON *.*, SELECT ON shopdb_full.*, UPDATE ON shopdb_full.shard_map, INSERT, UPDATE ON shopdb_full.store_shard_state.

```
connected: souqly_mover@localhost server_id 1 port 3306 TLS TLSv1.3
reads: shard_map 201, store_shard_state active 201
refused ER_TABLEACCESS_DENIED_ERROR: UPDATE orders SET status = status WHERE id = 0
refused ER_TABLEACCESS_DENIED_ERROR: DELETE FROM orders WHERE id = 0
refused ER_TABLEACCESS_DENIED_ERROR: INSERT INTO orders (id) SELECT 0 FROM DUAL WHERE 1 = 0
refused ER_TABLEACCESS_DENIED_ERROR: DELETE FROM store_shard_state WHERE store_id = 0
refused ER_TABLEACCESS_DENIED_ERROR: DELETE FROM shard_map WHERE store_id = 0
refused ER_TABLEACCESS_DENIED_ERROR: INSERT INTO shard_map (store_id, shard_id) SELECT 0, 0 FROM DUAL WHERE 1 = 0
refused ER_TABLEACCESS_DENIED_ERROR: CREATE TABLE x1_probe (id INT)
no TLS refused: ER_ACCESS_DENIED_ERROR
```
