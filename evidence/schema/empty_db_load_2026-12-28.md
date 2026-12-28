# S: db/schema/souqly_final_schema.sql loaded into an EMPTY MySQL 8.4 (2026-12-28 10:34 UTC)

The file was regenerated today from the live server by `db/s/export-schema.mts` (read-only: SHOW CREATE TABLE +
information_schema) after migrations 020/021, so it includes the X1 tables. sha256 (first 16) `2c635c5ddd282231`.

Test: a fresh `mysql:8.4` container (server 8.4.11), empty database `shopdb_full`, `foreign_key_checks = 1`,
`mysql --show-warnings shopdb_full < db/schema/souqly_final_schema.sql`.

| Check | Result |
|---|---|
| exit code | 0 (no error) |
| time | about 2 s |
| tables | 15 (12 + shards, shard_map, store_shard_state) |
| foreign keys | 17 (the export counted 17 on the server) |
| events partitions | 34 (monthly RANGE COLUMNS, as on the server) |
| indexes (distinct table, index) | 37 |
| warnings | 1: code 1681 "Integer display width is deprecated", from `products.is_active tinyint(1)`, a column of the original data set (MySQL keeps `tinyint(1)` as the boolean type) |

The container was removed after the test.
