# X1: souqly_mover grants on shard 0 after the REVOKE (2026-12-28T10:30:11Z)

The one-move grant (ops/shard1/shard0-mover-moveback.sql) was taken back with ops/shard1/shard0-mover-revoke.sql, run by Moqtada on the server.
Checked from the laptop as souqly_mover itself (`SHOW GRANTS FOR CURRENT_USER()`, TLS, password rotated on 28 Dec after it was printed in a session):

```
GRANT USAGE ON *.* TO `souqly_mover`@`localhost`
GRANT SELECT ON `shopdb_full`.* TO `souqly_mover`@`localhost`
GRANT UPDATE ON `shopdb_full`.`shard_map` TO `souqly_mover`@`localhost`
GRANT INSERT, UPDATE ON `shopdb_full`.`store_shard_state` TO `souqly_mover`@`localhost`
```

Back to the 4 grants it had before the move back: SELECT on shopdb_full.*, INSERT/UPDATE on store_shard_state, UPDATE on shard_map (no write on any store's rows on shard 0).
