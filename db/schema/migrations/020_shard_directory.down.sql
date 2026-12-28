-- 020 down · drop the shard directory (global DB). Safe while SHARDING_ENABLED=false and no store is on shard 1.
-- Refuse by hand if any row says otherwise: SELECT COUNT(*) FROM shard_map WHERE shard_id <> 0;  -- must be 0
DROP TABLE shard_map;
DROP TABLE shards;
