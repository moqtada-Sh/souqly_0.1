# X1: the shard_map invalidation channel, checked on the live API (flag on) 2026-12-28T08:30:13Z

API restarted with SHARDING_ENABLED=true at merge 0582e6f. The directory starts on the first store-scoped request
(a global read such as GET /api/stores does not touch it: right after the restart NUMSUB was 0 and no counter existed).
```
GET /api/stores/souqly-demo-store/products -> 200
warnings 'invalidation channel unavailable' in the API log: 0
PUBSUB NUMSUB souqly:shard_map -> 1

counters before:
souqly_shard_directory_total{event="refresh"} 1

PUBLISH souqly:shard_map '{}' -> receivers: 1

counters after the publish (invalidate +1: the cache was dropped):
souqly_shard_directory_total{event="refresh"} 1
souqly_shard_directory_total{event="invalidate"} 1

GET /api/stores/souqly-demo-store/products -> 200

counters after the next request (refresh +1: the directory was reloaded from shard_map):
souqly_shard_directory_total{event="refresh"} 2
souqly_shard_directory_total{event="invalidate"} 1
```
