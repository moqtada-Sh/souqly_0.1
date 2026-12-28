# X1 move of store 201: shard 0 -> 1

```
2026-12-28T02:04:14.673Z  move store 201: shard 0 -> shard 1 (rollback)
2026-12-28T02:04:14.682Z  directory: shard 0 migrating v6; source fence migrating; target fence incoming
2026-12-28T02:04:14.690Z  source fence -> active
2026-12-28T02:04:14.782Z  published souqly:shard_map {storeId: 201, version: 7}
2026-12-28T02:04:14.810Z  target idempotency_keys: 268 rows deleted
2026-12-28T02:04:14.829Z  target events: 565 rows deleted
2026-12-28T02:04:14.842Z  target payments: 268 rows deleted
2026-12-28T02:04:14.856Z  target order_items: 269 rows deleted
2026-12-28T02:04:14.871Z  target orders: 268 rows deleted
2026-12-28T02:04:14.880Z  target store_order_seq: 1 rows deleted
2026-12-28T02:04:14.891Z  target products: 12 rows deleted
2026-12-28T02:04:14.901Z  target users: 6 rows deleted
2026-12-28T02:04:14.910Z  target customers: 5 rows deleted
2026-12-28T02:04:14.916Z  target fence row removed; rollback done, the store is served by the source as before
```
