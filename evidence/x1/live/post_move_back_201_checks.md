# AFTER the move back (201: shard 1 -> 0): checks, store 201 (souqly-demo-store), 2026-12-28T10:01:11.669Z

## Logins on the moved store (live API)
- merchant merchant201@souqly.test: 200
  GET /api/merchant/orders: 200, first order -, server-timing db;dur=97.2;desc="1 queries", app;dur=1.1, total;dur=98.3
- demo shopper: 200

## Admin GMV (live API, scatter-gather)
- ILS: 200 orders 107,156 GMV 13,721,025.38 · 738.5 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":103.2,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":103.2,"ms":738.5},{"shard":1,"target":"primary","reason":"not_configured","ms":96.7}]}
- EUR: 200 orders 47,211 GMV 6,168,777.37 · 505.4 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":95.9,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":95.9,"ms":505.3},{"shard":1,"target":"primary","reason":"not_configured","ms":101.3}]}
- INR: 200 orders 3,034 GMV 431,368.89 · 315.9 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":95.1,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":95.1,"ms":315.9},{"shard":1,"target":"primary","reason":"not_configured","ms":100.4}]}
- USD: 200 orders 17,061 GMV 2,223,176.30 · 386.3 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":96.8,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":96.8,"ms":386.2},{"shard":1,"target":"primary","reason":"not_configured","ms":96}]}
- /api/admin/shards: store 201 on shard 0 (active, v5); stores per shard [[0,{"active":200}],[1,{"active":1}]]

## Rows (bounded by store_id; orders.store_id is indexed)
- directory: {"shardId":0,"state":"active","version":5}
- shard 0: fence {"state":"active","moved_to":null} · orders {"n":1,"min_id":6001794,"max_id":6001794,"shard1_ids":"0","max_number":"S201-00000001"} · next_seq 2
- shard 1: fence {"state":"moved","moved_to":0} · orders {"n":1,"min_id":6001794,"max_id":6001794,"shard1_ids":"0","max_number":"S201-00000001"} · next_seq 2
