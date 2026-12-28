-- 021 · X1 (sharding): the per-shard fence. This file runs on SHARD 0 (db/schema/migrate.js uses DB_PORT); shard 1
-- gets the same CREATE TABLE in its own DDL file, starting empty (the mover inserts 'incoming' rows there).
-- Design: docs/sharding.md §2.3. The fence is the final authority for writes: every write transaction on tenant data
-- starts with SELECT state, version FROM store_shard_state WHERE store_id = ? FOR SHARE and continues only on
-- 'active'; the mover's UPDATE to 'migrating' waits for in-flight writers and freezes the store on that shard.
-- States: active (owned here) · migrating (frozen during the delta) · incoming (copy in progress on the target,
-- not served) · moved (rows stay until the post-submission cleanup; refused for reads and writes; moved_to says where).
-- Same type rule as 020: store_id is INT UNSIGNED like stores.id (audit §1).
CREATE TABLE store_shard_state (
  store_id   INT UNSIGNED NOT NULL PRIMARY KEY,
  state      ENUM('active','migrating','incoming','moved') NOT NULL,
  version    INT UNSIGNED NOT NULL,
  moved_to   TINYINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_sss_store FOREIGN KEY (store_id) REFERENCES stores (id),
  CONSTRAINT chk_sss_moved CHECK ((state = 'moved') = (moved_to IS NOT NULL))
) ENGINE=InnoDB;

-- Shard 0 owns every store today: one 'active' row per store (201 rows; reads stores by PK).
INSERT INTO store_shard_state (store_id, state, version) SELECT id, 'active', 1 FROM stores;

-- checks (read-only)
SELECT state, COUNT(*) AS stores FROM store_shard_state GROUP BY state;
SELECT COUNT(*) AS stores_without_fence FROM stores s LEFT JOIN store_shard_state f ON f.store_id = s.id WHERE f.store_id IS NULL;
