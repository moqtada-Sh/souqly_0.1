# X1: moving store 201 back to shard 0 (for the video) stopped at stage 1 (2026-12-28 09:41 UTC)

## Why this move runs without the checkout driver

Every order created on shard 1 gets an id from shard 1's range (≥ 10¹², docs/sharding.md §7). A checkout during
a 1 → 0 move would create such an order and the move would copy it to shard 0. Shard 0's `AUTO_INCREMENT` would then
jump into shard 1's range, and the two shards could issue the same ids. The mover refuses a move to shard 0 while the
store has ids ≥ 10¹². So this direction runs with no writes to the store. Before it: the demo was restored on
shard 1 (only S201-00000001, id 6001794).

## What happened

- Dry run (`move_201_2026-12-28T09-39-51_dry.md`): directory shard 1 active v3, source fence active, target fence
  `moved`, store 201 on shard 1 = S201-00000001 only.
- Checks before (`live/before_move_back_201_checks.md`): logins 200, GMV in 4 currencies as before, 201 on shard 1.
- Move (`move_201_2026-12-28T09-41-38.md`): stage 1 set the target fence on shard 0 to `incoming`, then the copy's
  first upsert failed: `INSERT, UPDATE command denied to user 'souqly_mover'@'localhost' for table 'customers'`.
  On shard 0, the mover has SELECT, INSERT/UPDATE on `store_shard_state` and UPDATE on `shard_map` only
  (`ops/shard1/shard0-mover.local.sql`). That is deliberate: it can never write a real store's rows on shard 0.
  No row was copied and nothing was frozen.
- `--rollback` was **not** run. For a target that already holds a previous copy, it would delete every row of
  store 201 on shard 0 and remove the fence row, instead of returning the fence to `moved`. (It was written for a
  target with no earlier copy.)

## State left (checked read-only after the stop: `live/after_stopped_move_back_201_checks.md`)

| | Value |
|---|---|
| directory | store 201 → shard 1, active, v3 |
| shard 1 | fence active · 1 order (S201-00000001) · next_seq 2 · assertGapFree passed |
| shard 0 | fence **`incoming`** (was `moved`, moved_to 1) · the frozen copy: 36 orders up to S201-00000036 · next_seq 37 |
| service | merchant201 and the demo shopper log in (200); GMV unchanged; `/admin/shards`: 201 on shard 1, 200 on shard 1 |

The `incoming` fence is harmless for service. The directory sends every request to shard 1. Reads skip
`incoming` copies just as they skip `moved` ones. A write that reaches shard 0 from a stale cache gets 503
`STORE_MIGRATING` (a retry) instead of `STORE_MOVED`. It should still go back to `moved` (one statement, waiting
for approval).
