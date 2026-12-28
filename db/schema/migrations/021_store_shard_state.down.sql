-- 021 down · drop the fence on a shard. Only while SHARDING_ENABLED=false and every row is 'active' on shard 0:
-- SELECT COUNT(*) FROM store_shard_state WHERE state <> 'active';  -- must be 0 before this runs
DROP TABLE store_shard_state;
