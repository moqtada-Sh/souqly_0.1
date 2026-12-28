# X1: live move of 201 not started (2026-12-28 03:12 UTC)

Step 3 (flag on, every store on shard 0) matched flag off: `flag_on_regression/summary.md`.

Before the live move, a check found that the API never subscribes to the `souqly:shard_map` invalidation channel:
`getRedis().duplicate()` starts a new connection that inherits `enableOfflineQueue: false`, so `SUBSCRIBE` fails
at once ("Stream isn't writeable") and the directory logs "invalidation channel unavailable (TTL only)".
Measured on the local Redis: `PUBSUB NUMSUB souqly:shard_map` = 0 without the fix, 1 with it.

What it means: after a flip the API learns the new owner from the 5 s directory TTL or from the fence (a write on
the old copy gets `moved`, the cache is invalidated and the write retried once on the new shard). The rehearsal ran
with the same code, so its results (135/135 orders, gap-free, 184 ms freeze) already cover the TTL + fence path.
Reads during those few seconds would come from the frozen copy, which holds the same data at the flip.

Why the move was not run: the overnight rule is to stop DB work when something unexpected comes up, and the fix is a
backend change that needs approval. The fix and its test are on branch `x1-directory-subscriber-fix` (one commit;
suite 280/280 flag off, 276 + 4 skipped flag on; typecheck and lint clean). Not merged.

To continue: approve the fix (merge), restart the API with `SHARDING_ENABLED=true`, then the live move of 201 and the
move of 200 as planned. `db/x1/demo-state.mts save|restore` keeps the demo snapshot across the move.
