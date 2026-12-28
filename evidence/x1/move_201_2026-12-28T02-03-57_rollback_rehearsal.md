# X1 move of store 201: shard 0 -> 1

```
2026-12-28T02:03:57.601Z  move store 201: shard 0 -> shard 1 (rollback)
2026-12-28T02:03:57.611Z  directory: shard 0 migrating v4; source fence migrating; target fence incoming
2026-12-28T02:03:57.617Z  source fence -> active
2026-12-28T02:03:57.707Z  published souqly:shard_map {storeId: 201, version: 5}
2026-12-28T02:03:57.737Z  target idempotency_keys: 220 rows deleted
2026-12-28T02:03:57.756Z  target events: 469 rows deleted
2026-12-28T02:03:57.770Z  target payments: 220 rows deleted
2026-12-28T02:03:57.786Z  target order_items: 221 rows deleted
2026-12-28T02:03:57.800Z  target orders: 220 rows deleted
2026-12-28T02:03:57.813Z  target store_order_seq: 1 rows deleted
2026-12-28T02:03:57.822Z  target products: 12 rows deleted
2026-12-28T02:03:57.843Z  target users: 6 rows deleted
2026-12-28T02:03:57.853Z  target customers: 5 rows deleted
2026-12-28T02:03:57.861Z  target fence row removed; rollback done, the store is served by the source as before
```
