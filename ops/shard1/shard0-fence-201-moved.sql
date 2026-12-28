-- X1: put store 201's fence on shard 0 back to 'moved' after the stopped move back (evidence/x1/move_back_201_stopped_2026-12-28.md).
-- One row, shard 0 (port 3306, via the tunnel 13306). Run as souqly_mover or souqly_dba. NOT RUN: needs approval.
USE shopdb_full;
UPDATE store_shard_state SET state = 'moved', moved_to = 1, version = version + 1
 WHERE store_id = 201 AND state = 'incoming';
SELECT store_id, state, moved_to, version FROM store_shard_state WHERE store_id = 201;
