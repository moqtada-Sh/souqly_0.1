# X1 step 3: SHARDING_ENABLED=true with every store on shard 0, compared with the flag off

2026-12-28, 02:20–03:10 UTC. API on port 4000 restarted with `SHARDING_ENABLED=true` after commit 7af24c4.

## What the first pass found (fixed before this run, commit 7af24c4, plus one more)

1. The admin GMV report read shard 0's primary with the flag on. Now shard 0's part reads the replica behind the GTID
   guard, and `readFrom.shards` shows where each part was read.
2. Elasticsearch marketplace hydration lost the relevance order with the flag on. Now it keeps it.
3. Scripts did not exit with the flag on: the shard pools and the directory's Redis subscriber stayed open
   (`closeWithPool`). The main Redis client that the directory opens also stayed open: it now closes with the pool
   too (`closeWithPool(closeRedis)` in `src/db/shards.ts`). demo:t04 now exits in 8 s.
4. Two tests assumed the flag was off. They are now flag-aware.

## Results

| Check | Flag off | Flag on | Same? |
|---|---|---|---|
| Full suite (`RUN_SLOW=1`) | 279 passed | 275 passed, 4 skipped (the flag-off-only routing tests) | yes (`suite_flag_off.txt`, `suite_flag_on.txt`) |
| demo:t04 | `evidence/t04/demo_2026-12-28T01-04-26.txt` | `evidence/t04/demo_2026-12-28T03-00-08.txt` | identical after removing times and ids |
| measure:checkout p50 / p95 (db part, ms) | 511.7 / 530.9; 507.5 / 528.8 | 506.9 / 541.6; 499.5 / 512.9 | yes, alternated back to back (`evidence/perf/checkout_2026-12-28T03-0*.txt`) |
| proof:isolation | 18/18 | 18/18, 8 violation lines (`evidence/tenant-isolation/2026-12-28T03-01-06`) | yes |
| GMV ILS / EUR / INR | 13,721,025.38 / 6,168,777.37 / 431,368.89 | the same | yes (`gmv_flag_off_vs_on_2026-12-28.md`) |
| GMV read source | replica, waitMs ~100 | shard 0: replica, waitMs ~100; shard 1: its primary, ~100 ms, in parallel | as designed |
| compare-demo | — | GTID :1-1558 on both, S201-00000001, next_seq 2, gap-free (`compare_demo_flag_on.txt`) | yes |

One checkout run with the flag on had p95 758.9 ms (`checkout_2026-12-28T03-01-04.txt`). Four runs alternated right
after it (off, on, off, on) were all the same, so that one was tunnel jitter.
