# post-move checks, store 201 (souqly-demo-store), 2026-12-28T08:33:33.016Z

## Logins on the moved store (live API)
- merchant merchant201@souqly.test: 200
  GET /api/merchant/orders: 200, first order -, server-timing db;dur=108.9;desc="1 queries", app;dur=3.8, total;dur=112.7
- demo shopper: 200

## Admin GMV (live API, scatter-gather)
- ILS: 200 orders 107,156 GMV 13,721,025.38 · 1107.9 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":419.1,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":419.1,"ms":1102.2},{"shard":1,"target":"primary","reason":"not_configured","ms":109.7}]}
- EUR: 200 orders 47,211 GMV 6,168,777.37 · 511.3 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":101.7,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":101.7,"ms":510.8},{"shard":1,"target":"primary","reason":"not_configured","ms":102.2}]}
- INR: 200 orders 3,034 GMV 431,368.89 · 327.8 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":97.8,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":97.8,"ms":327.3},{"shard":1,"target":"primary","reason":"not_configured","ms":98.4}]}
- USD: 200 orders 17,061 GMV 2,223,176.30 · 401.5 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":101.3,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":101.3,"ms":401},{"shard":1,"target":"primary","reason":"not_configured","ms":104.2}]}
- /api/admin/shards: store 201 on shard 1 (active, v3); stores per shard [[0,{"active":200}],[1,{"active":1}]]

## Rows (bounded by store_id; orders.store_id is indexed)
- directory: {"shardId":1,"state":"active","version":3}
- shard 0: fence {"state":"moved","moved_to":1} · orders {"n":36,"min_id":6001794,"max_id":6003173,"shard1_ids":"0","max_number":"S201-00000036"} · next_seq 37
- shard 1: fence {"state":"active","moved_to":null} · orders {"n":120,"min_id":6001794,"max_id":1000000000083,"shard1_ids":"84","max_number":"S201-00000120"} · next_seq 121
