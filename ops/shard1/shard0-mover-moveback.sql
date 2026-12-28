-- X1 (option, NOT RUN: needs approval): let souqly_mover write store rows on shard 0 for ONE move back of the demo
-- store 201 (shard 1 -> 0), then take it away again. Run as souqly_dba on shard 0 (port 3306, tunnel 13306).
-- Today on shard 0 the mover has: SELECT on shopdb_full.*, INSERT/UPDATE on store_shard_state, UPDATE on shard_map.
-- The move tool scopes every write to store_id = 201 (or that store's orders); the delta deletes on the target only
-- the rows that are gone on the source (the 35 demo orders S201-00000002..36 and their rows).

USE shopdb_full;
-- before the move
GRANT INSERT, UPDATE, DELETE ON shopdb_full.customers        TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.users            TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.products         TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.store_order_seq  TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.orders           TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.order_items      TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.payments         TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.events           TO 'souqly_mover'@'localhost';
GRANT INSERT, UPDATE, DELETE ON shopdb_full.idempotency_keys TO 'souqly_mover'@'localhost';
SHOW GRANTS FOR 'souqly_mover'@'localhost';

-- right after the move (same session or the next one)
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.customers        FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.users            FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.products         FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.store_order_seq  FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.orders           FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.order_items      FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.payments         FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.events           FROM 'souqly_mover'@'localhost';
-- REVOKE INSERT, UPDATE, DELETE ON shopdb_full.idempotency_keys FROM 'souqly_mover'@'localhost';
-- SHOW GRANTS FOR 'souqly_mover'@'localhost';
