# BEFORE the move: checks, store 200 (reid-ferguson-and-sanchez-eu-sho-200), 2026-12-28T08:34:33.518Z

## Logins on the moved store (live API)
- merchant merchant200@souqly.test: 200
  GET /api/merchant/orders: 200, first order -, server-timing db;dur=100.3;desc="1 queries", app;dur=4.3, total;dur=104.6

## Admin GMV (live API, scatter-gather)
- ILS: 200 orders 107,156 GMV 13,721,025.38 · 736.8 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":101.3,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":101.3,"ms":736.2},{"shard":1,"target":"primary","reason":"not_configured","ms":102.6}]}
- EUR: 200 orders 47,211 GMV 6,168,777.37 · 558.9 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":100.3,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":100.3,"ms":558.3},{"shard":1,"target":"primary","reason":"not_configured","ms":147.8}]}
- INR: 200 orders 3,034 GMV 431,368.89 · 342.9 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":97.8,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":97.8,"ms":342.5},{"shard":1,"target":"primary","reason":"not_configured","ms":100.9}]}
- USD: 200 orders 17,061 GMV 2,223,176.30 · 369.4 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":97.2,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":97.2,"ms":368.7},{"shard":1,"target":"primary","reason":"not_configured","ms":100.8}]}
- /api/admin/shards: store 200 on shard 0 (active, v1); stores per shard [[0,{"active":200}],[1,{"active":1}]]

## Rows (bounded by store_id; orders.store_id is indexed)
- directory: {"shardId":0,"state":"active","version":1}
- shard 0: fence {"state":"active","moved_to":null} · orders {"n":490,"min_id":14330,"max_id":5996589,"shard1_ids":"0","max_number":"S200-00000490"} · next_seq 491
- shard 1: fence null · orders {"n":0,"min_id":null,"max_id":null,"shard1_ids":null,"max_number":null} · next_seq null
