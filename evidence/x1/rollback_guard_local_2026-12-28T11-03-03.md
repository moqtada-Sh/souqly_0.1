# X1 · --rollback guard, local test in both directions (2026-12-28T11-03-03)

Local containers only (mysql:8.4, synthetic store 201); the course server was not used.
Command: `(from backend/) npx tsx ../db/x1/rehearsal/rollback-guard-test.mts`

## U. the rule (rollbackRefusal)
- PASS fresh target, fence incoming v1, to 1: allowed
- PASS no target fence (stage 1 never ran), to 1: allowed
- PASS target shard 0: refused
- PASS target fence incoming v2 (was moved): refused
- PASS target fence moved: refused
- PASS target fence active: refused

containers up: shard 0 (33316) final schema + synthetic store 201 (1 row in each of 8 tables, 1 order); shard 1 (33317) shard1_schema
store 201 rows on shard 0: 8

## A. 0 -> 1, fresh target, stopped after the copy, then --rollback

`move-store --to 1 --stop-after copy` -> exit 1
```
2026-12-28T11:02:52.772Z  STOPPED: --stop-after copy (rehearsal: simulated failure)
```
- PASS move stopped after the copy (exit 1)
- PASS shard 1 has the partial copy (8 rows)

`move-store --to 1 --rollback` -> exit 0
```
2026-12-28T11:02:53.819Z  target idempotency_keys: 1 rows deleted
2026-12-28T11:02:53.821Z  target events: 0 rows deleted
2026-12-28T11:02:53.835Z  target payments: 1 rows deleted
2026-12-28T11:02:53.846Z  target order_items: 1 rows deleted
2026-12-28T11:02:53.857Z  target orders: 1 rows deleted
2026-12-28T11:02:53.868Z  target store_order_seq: 1 rows deleted
2026-12-28T11:02:53.878Z  target products: 1 rows deleted
2026-12-28T11:02:53.889Z  target users: 1 rows deleted
2026-12-28T11:02:53.902Z  target customers: 1 rows deleted
2026-12-28T11:02:53.912Z  target fence row removed; rollback done, the store is served by the source as before
```
- PASS rollback allowed (exit 0)
- PASS partial copy deleted on shard 1
- PASS shard 1 fence row removed
- PASS shard 0 untouched: all rows, fence active

## L. 0 -> 1 with a leftover customer on shard 1 and no fence row

`move-store --to 1 ` -> exit 1
```
2026-12-28T11:02:54.997Z  STOPPED: target has 1 customers rows of this store but no fence row: a leftover, clean it up by hand first
```
- PASS move refused to start (exit 1)
- PASS no fence written on shard 1

## B. full 0 -> 1, then the move back 1 -> 0 stopped after the copy, then --rollback

`move-store --to 1 ` -> exit 0
```
2026-12-28T11:02:56.428Z  6 FLIP: store 201 served by shard 1; source copy kept, fenced moved (write freeze 181 ms)
```
- PASS move 0 -> 1 flipped (exit 0)
- PASS directory: shard 1; shard 0 fence moved

`move-store --to 0 --stop-after freeze` -> exit 1
```
2026-12-28T11:02:57.567Z  STOPPED: --stop-after freeze (rehearsal: simulated failure) -- the store is FROZEN: run --rollback (or fix and re-run)
```
- PASS move back stopped while frozen (exit 1)
- PASS shard 0 fence is incoming with version > 1 (incoming v4)

`move-store --to 0 --rollback` -> exit 1
```
2026-12-28T11:02:58.612Z  rollback REFUSED, nothing written (it would delete the target's earlier copy of the store).
2026-12-28T11:02:58.612Z  STOPPED: --rollback refused: the target is shard 0, every store's original home: it held the store's rows before this move
```
- PASS rollback REFUSED (exit 1)
- PASS shard 0 keeps all rows of the store (8 rows)
- PASS nothing written by the refusal: fence still incoming, directory still migrating
- PASS after the hand unfreeze: directory shard 1 active, shard 0 fence moved

## C. move back 1 -> 0 completed, then 0 -> 1 again (shard 1 holds the old fenced copy), stopped, then --rollback

`move-store --to 0 ` -> exit 0
```
2026-12-28T11:02:59.947Z  6 FLIP: store 201 served by shard 0; source copy kept, fenced moved (write freeze 103 ms)
```
- PASS move back 1 -> 0 flipped (exit 0)
- PASS shard 1 fence moved, its copy kept

`move-store --to 1 --stop-after copy` -> exit 1
```
2026-12-28T11:03:01.137Z  STOPPED: --stop-after copy (rehearsal: simulated failure)
```
- PASS move 0 -> 1 stopped after the copy (exit 1)

`move-store --to 1 --rollback` -> exit 1
```
2026-12-28T11:03:02.274Z  rollback REFUSED, nothing written (it would delete the target's earlier copy of the store).
2026-12-28T11:03:02.274Z  STOPPED: --rollback refused: the target fence existed before this move (version 7): the target held an earlier copy
```
- PASS rollback REFUSED (exit 1)
- PASS shard 1 keeps all its rows
- PASS shard 0 untouched: all rows

**ALL PASS** · containers removed
