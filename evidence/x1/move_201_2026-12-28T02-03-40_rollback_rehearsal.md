# X1 move of store 201: shard 0 -> 1

```
2026-12-28T02:03:40.753Z  move store 201: shard 0 -> shard 1 (rollback)
2026-12-28T02:03:40.764Z  directory: shard 0 migrating v2; source fence migrating; target fence incoming
2026-12-28T02:03:40.772Z  source fence -> active
2026-12-28T02:03:40.859Z  published souqly:shard_map {storeId: 201, version: 3}
2026-12-28T02:03:40.897Z  target idempotency_keys: 166 rows deleted
2026-12-28T02:03:40.926Z  target events: 361 rows deleted
2026-12-28T02:03:40.964Z  target payments: 166 rows deleted
2026-12-28T02:03:40.983Z  target order_items: 167 rows deleted
2026-12-28T02:03:41.000Z  target orders: 166 rows deleted
2026-12-28T02:03:41.012Z  target store_order_seq: 1 rows deleted
2026-12-28T02:03:41.022Z  target products: 12 rows deleted
2026-12-28T02:03:41.040Z  target users: 6 rows deleted
2026-12-28T02:03:41.052Z  target customers: 5 rows deleted
2026-12-28T02:03:41.058Z  target fence row removed; rollback done, the store is served by the source as before
```
