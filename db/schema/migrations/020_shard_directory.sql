-- 020 · X1 (sharding): the shard directory, on the GLOBAL DB only (shard 0, shopdb_full). Run by db/schema/migrate.js.
-- Design: docs/sharding.md §2.1. The read-only audit (§1, evidence/x1/audit_2026-12-28T01-17-34.md) passed:
--   * stores.id is INT UNSIGNED, so store_id below is INT UNSIGNED (the FK needs the exact type);
--   * no customer belongs to more than one store (all six cross-store checks are 0).
-- Small tables (2 + 201 rows); the INSERT ... SELECT reads stores (201 rows, PK). No change to any existing table.
-- Host, port and credentials of a shard are NOT stored here: they live in the API's .env (DB_SHARD1_PORT, ...).
CREATE TABLE shards (
  shard_id   TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  name       VARCHAR(32) NOT NULL,
  status     ENUM('active','draining','down') NOT NULL DEFAULT 'active',
  id_base    BIGINT UNSIGNED NOT NULL COMMENT 'first AUTO_INCREMENT value on this shard (docs/sharding.md §7)',
  UNIQUE KEY uq_shards_name (name)
) ENGINE=InnoDB;

CREATE TABLE shard_map (
  store_id   INT UNSIGNED NOT NULL PRIMARY KEY,
  shard_id   TINYINT UNSIGNED NOT NULL,
  state      ENUM('active','migrating','readonly') NOT NULL DEFAULT 'active',
  version    INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'bumped on every change; the mover flips with compare-and-set',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY ix_shard_map_shard (shard_id),
  CONSTRAINT fk_shard_map_store FOREIGN KEY (store_id) REFERENCES stores (id),
  CONSTRAINT fk_shard_map_shard FOREIGN KEY (shard_id) REFERENCES shards (shard_id)
) ENGINE=InnoDB;

INSERT INTO shards (shard_id, name, status, id_base) VALUES (0, 'shard0', 'active', 0), (1, 'shard1', 'active', 1000000000000);
INSERT INTO shard_map (store_id, shard_id) SELECT id, 0 FROM stores;

-- checks (read-only): 2 shards; one map row per store, all on shard 0
SELECT COUNT(*) AS shards FROM shards;
SELECT shard_id, state, COUNT(*) AS stores FROM shard_map GROUP BY shard_id, state;
SELECT COUNT(*) AS stores_without_map FROM stores s LEFT JOIN shard_map m ON m.store_id = s.id WHERE m.store_id IS NULL;
