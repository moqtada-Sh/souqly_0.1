# X1 move of store 201: shard 0 -> 1

```
2026-12-28T02:09:35.272Z  move store 201: shard 0 -> shard 1 (rollback)
2026-12-28T02:09:35.284Z  directory: shard 0 migrating v2; source fence migrating; target fence incoming
2026-12-28T02:09:35.291Z  source fence -> active
2026-12-28T02:09:35.407Z  published souqly:shard_map {storeId: 201, version: 3}
2026-12-28T02:09:35.444Z  target idempotency_keys: 31 rows deleted
2026-12-28T02:09:35.463Z  target events: 91 rows deleted
2026-12-28T02:09:35.479Z  target payments: 31 rows deleted
2026-12-28T02:09:35.532Z  target order_items: 32 rows deleted
2026-12-28T02:09:35.555Z  target orders: 31 rows deleted
2026-12-28T02:09:35.571Z  target store_order_seq: 1 rows deleted
2026-12-28T02:09:35.584Z  target products: 12 rows deleted
2026-12-28T02:09:35.597Z  target users: 6 rows deleted
2026-12-28T02:09:35.618Z  target customers: 5 rows deleted
2026-12-28T02:09:35.625Z  target fence row removed; rollback done, the store is served by the source as before
```
