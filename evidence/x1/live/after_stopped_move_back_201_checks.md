# AFTER the stopped move back (201 stays on shard 1): checks, store 201 (souqly-demo-store), 2026-12-28T09:42:10.795Z

## Logins on the moved store (live API)
- merchant merchant201@souqly.test: 200
  GET /api/merchant/orders: 200, first order -, server-timing db;dur=96.5;desc="1 queries", app;dur=1.2, total;dur=97.7
- demo shopper: 200

## Admin GMV (live API, scatter-gather)
- ILS: 200 orders 107,156 GMV 13,721,025.38 · 728.7 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":97.3,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":97.3,"ms":728.7},{"shard":1,"target":"primary","reason":"not_configured","ms":97}]}
- EUR: 200 orders 47,211 GMV 6,168,777.37 · 504.8 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":97.3,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":97.3,"ms":504.6},{"shard":1,"target":"primary","reason":"not_configured","ms":97.8}]}
- INR: 200 orders 3,034 GMV 431,368.89 · 334.1 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":105.4,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":105.4,"ms":334},{"shard":1,"target":"primary","reason":"not_configured","ms":102.9}]}
- USD: 200 orders 17,061 GMV 2,223,176.30 · 387 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":96.4,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":96.4,"ms":386.9},{"shard":1,"target":"primary","reason":"not_configured","ms":96.7}]}
- /api/admin/shards: store 201 on shard 1 (active, v3); stores per shard [[0,{"active":199}],[1,{"active":2}]]

## Rows (bounded by store_id; orders.store_id is indexed)
- directory: {"shardId":1,"state":"active","version":3}
- shard 0: fence {"state":"incoming","moved_to":null} · orders {"n":36,"min_id":6001794,"max_id":6003173,"shard1_ids":"0","max_number":"S201-00000036"} · next_seq 37
- shard 1: fence {"state":"active","moved_to":null} · orders {"n":1,"min_id":6001794,"max_id":6001794,"shard1_ids":"0","max_number":"S201-00000001"} · next_seq 2
