# SearchFallbackActive

**Meaning.** `SEARCH_ENGINE=es`, but searches are being answered by the T01 `LIKE` statements
(`X-Search-Engine: mysql-fallback`): Elasticsearch did not answer within `ES_TIMEOUT_MS` (300 ms), answered with an
error, or the circuit breaker is open (3 failed searches in a row → Elasticsearch is skipped for 30 s). Search still
works and is still tenant-safe; typo tolerance, ranking and the speed of the marketplace search are lost.

**Look first**
1. Grafana → *Search* row: which `reason` (timeout, error, breaker_open) and since when.
2. `docker compose -f ops/search/docker-compose.yml ps` and `logs elasticsearch` (memory, disk watermark, restarts).
3. `curl -u elastic:<pw> http://127.0.0.1:9200/_cluster/health` (red: shards missing).
4. The API log: `event: "search_fallback"` lines with the error text.

**Usual causes.** The Elasticsearch container stopped (laptop sleep, Docker restart); the heap is full; the disk
watermark made the index read-only; the `products` alias points nowhere after a failed reload.

**Fix.** Start Elasticsearch again (`docker compose -f ops/search/docker-compose.yml up -d`); the breaker closes by
itself after 30 s and the next search goes to Elasticsearch. If the index is missing or stale:
`npx tsx ../db/x3/sync.mts full` (from backend/). To stop using Elasticsearch on purpose: `SEARCH_ENGINE=mysql`
in backend/.env and restart the API.

**Over when** `X-Search-Engine: es` again and the alert resolves.
