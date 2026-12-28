# post-move checks, store 200 (reid-ferguson-and-sanchez-eu-sho-200), 2026-12-28T08:35:11.931Z

## Logins on the moved store (live API)
- merchant merchant200@souqly.test: 200
  GET /api/merchant/orders: 200, first order -, server-timing db;dur=100.5;desc="1 queries", app;dur=5.5, total;dur=106

## Admin GMV (live API, scatter-gather)
- ILS: 200 orders 107,156 GMV 13,721,025.38 · 745.4 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":100.7,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":100.7,"ms":745.2},{"shard":1,"target":"primary","reason":"not_configured","ms":103.6}]}
- EUR: 200 orders 47,211 GMV 6,168,777.37 · 507.4 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":98.5,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":98.5,"ms":503.3},{"shard":1,"target":"primary","reason":"not_configured","ms":98.3}]}
- INR: 200 orders 3,034 GMV 431,368.89 · 334.4 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":104.5,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":104.5,"ms":334.2},{"shard":1,"target":"primary","reason":"not_configured","ms":103.4}]}
- USD: 200 orders 17,061 GMV 2,223,176.30 · 395.2 ms · readFrom {"target":"shards:0,1","reason":"scatter_gather","waitMs":104.4,"shards":[{"shard":0,"target":"replica","reason":"ok","waitMs":104.4,"ms":394.8},{"shard":1,"target":"primary","reason":"not_configured","ms":102.1}]}
- /api/admin/shards: store 200 on shard 1 (active, v3); stores per shard [[0,{"active":199}],[1,{"active":2}]]

## Rows (bounded by store_id; orders.store_id is indexed)
- directory: {"shardId":1,"state":"active","version":3}
- shard 0: fence {"state":"moved","moved_to":1} · orders {"n":490,"min_id":14330,"max_id":5996589,"shard1_ids":"0","max_number":"S200-00000490"} · next_seq 491
- shard 1: fence {"state":"active","moved_to":null} · orders {"n":490,"min_id":14330,"max_id":5996589,"shard1_ids":"0","max_number":"S200-00000490"} · next_seq 491
REPORT_ANCHOR 2026-09-12 store 200 on shard 1, in the report window: {"n":32,"gmv":"3645.86","first_day":"2026-08-14","last_day":"2026-09-12"}
