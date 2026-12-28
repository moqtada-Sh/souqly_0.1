# X1 move of store 201: shard 0 -> 1

```
2026-12-28T02:03:23.676Z  move store 201: shard 0 -> shard 1 (rollback)
2026-12-28T02:03:23.686Z  directory: shard 0 active v1; source fence active; target fence incoming
2026-12-28T02:03:23.719Z  target idempotency_keys: 94 rows deleted
2026-12-28T02:03:23.734Z  target events: 217 rows deleted
2026-12-28T02:03:23.747Z  target payments: 94 rows deleted
2026-12-28T02:03:23.761Z  target order_items: 95 rows deleted
2026-12-28T02:03:23.776Z  target orders: 94 rows deleted
2026-12-28T02:03:23.786Z  target store_order_seq: 1 rows deleted
2026-12-28T02:03:23.795Z  target products: 12 rows deleted
2026-12-28T02:03:23.808Z  target users: 6 rows deleted
2026-12-28T02:03:23.818Z  target customers: 5 rows deleted
2026-12-28T02:03:23.825Z  target fence row removed; rollback done, the store is served by the source as before
```
