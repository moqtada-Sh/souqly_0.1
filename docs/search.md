# Search with Elasticsearch, and Kibana (bonus X3 + X4)

## What runs where

| Piece | Where | Notes |
|---|---|---|
| Elasticsearch 9.1.5 | laptop, Docker (`ops/search/`), 127.0.0.1:9200 | single node, security on, heap 1 GB (container 2 GB) |
| Kibana 9.1.5 | laptop, Docker, 127.0.0.1:5601 | log in as `elastic` (password in `ops/search/.env`, git-ignored) |
| `products` alias → `products_vN` | Elasticsearch | 60,013 docs = MySQL; the previous index is kept for an instant rollback |
| `orders` alias | Elasticsearch | the orders of the 90 days before the data anchor, for Kibana only |
| `search-logs-YYYY.MM.DD` | Elasticsearch | one document per search the API answers |

Users: `souqly_api` (search `products`, write product docs, append search logs) and `souqly_indexer` (create
indices, move aliases) — `ops/search/setup.sh`. Nothing runs on the course server.

## How a search is answered (`backend/src/modules/catalog/catalog.search.ts`)

1. `SEARCH_ENGINE=es` (decision 19 Dec 2026, from the numbers below): Elasticsearch **ranks** and returns product
   ids only — `bool` filter `is_active` (+ `store_id` for an in-store search) and `multi_match` on `title`
   (English light stemming) and `title.prefix` (edge n-grams), `fuzziness: AUTO`, `operator: and`.
2. MySQL returns the rows for those ids (`src/sql/search.ts`): in a store `WHERE store_id = ? AND is_active = 1 AND id IN (?)`,
   so the tenant predicate stays in SQL (T03) and prices and stock are always current. An id of another store that
   Elasticsearch might return is dropped (tested).
3. In-store: the store id comes from the resolved slug (`StoreId`), never from the query string or body; the ES
   client cannot be called without it (tested: `?store_id=1` is ignored).
4. **Fallback:** a timeout (300 ms), an error, or an open circuit breaker (3 failed searches → Elasticsearch is
   skipped for 30 s) → the same T01 `LIKE` statement answers. The answer says which engine answered:
   `X-Search-Engine: es | mysql | mysql-fallback`; `Server-Timing` adds `es;dur=…`.
5. Every search is counted (`search_requests_total{scope, engine, reason}`) and logged to `search-logs-*`.
   A search answered while Elasticsearch is down cannot be logged *into* Elasticsearch, so outages are seen in
   Prometheus/Grafana (the counter), and Kibana shows the searches Elasticsearch was up to record.
   Alert **SearchFallbackActive** (runbook `docs/runbooks/search-fallback.md`).

## Keeping the index in step with MySQL

| Change | How it reaches Elasticsearch | Delay |
|---|---|---|
| Merchant creates or edits a product (title, category, price, active) | write-through after the answer went out (`src/search/writeThrough.ts`) | milliseconds |
| Anything else: a failed write-through, a restore, a repair as root, a script | `npx tsx ../db/x3/sync.mts incremental` (or `loop 60`), driven by `products.updated_at` (migration 019) | ≤ 1 run |
| Rebuild / mapping change | `sync.mts full`: new `products_vN`, count check, atomic alias swap | ~1–2 min |

`products.updated_at` (019, `ALGORITHM=INSTANT`, applied 19 Dec in 174 ms) changes on every UPDATE that changes a
value, so every checkout (stock) bumps it too; stock is not indexed, so those re-index without visible change.
Results never depend on the index for price or stock (step 2).

## Numbers (evidence/x3/compare_2026-12-19T16-59-45.md)

Server time: MySQL `EXPLAIN ANALYZE`, Elasticsearch `took` (so the SSH tunnel, ~100 ms to MySQL, does not decide).

| Search | MySQL LIKE p50 | Elasticsearch p50 | zero results MySQL / ES |
|---|---|---|---|
| in store, a word | 7.0 ms | 5.0 ms | 0 / 0 of 12 |
| in store, a typo | 6.8 ms | 4.0 ms | **11 / 0** of 12 |
| in store, two words not next to each other | 7.0 ms | 6.0 ms | **6 / 0** of 6 |
| marketplace, a word | **52.1 ms** | **6.0 ms** | 0 / 0 of 12 |
| marketplace, a typo | 51.7 ms | 3.0 ms | **11 / 0** of 12 |

## Why Elasticsearch is not a luxury here

The live drill (evidence/x3/fallback_2026-12-19.md) is the argument, measured rather than claimed:

- **With Elasticsearch** the same marketplace searches cost 3–7 ms on the search side, whatever MySQL is doing.
- **Without it**, search is a `LIKE '%word%'` full scan of the 60K products *on the shared OLTP database*. In the
  comparison that was 52 ms of server time; during the drill, with the shared server busier, the same statement took
  **2.6–5.2 s** (all of it MySQL time in the API log), and the API's p95 crossed the 1 s target so the
  **SouqlyApiLatencyP95High** alert fired on its own (2.63 s), next to **SearchFallbackActive**.
- So search load lands exactly where the checkouts and merchant dashboards run: under load, searching slows the
  store, and the store's load slows searching. Elasticsearch moves that work off the transactional database, and
  adds what `LIKE` cannot do at any speed: 11 of 12 typo searches and 6 of 6 two-word searches found nothing with
  `LIKE`, all of them found products with Elasticsearch.
- And it can be turned off safely: the fallback kept every one of 226 searches answering (200) during the outage,
  with the tenant predicate still in SQL.

## Video guide (about 4 minutes)

1. **Terminal**: `curl -sD - -o /dev/null "http://127.0.0.1:4000/api/search?q=ygoa"` → `X-Search-Engine: es`,
   `Server-Timing … es;dur=…`. Same with `SEARCH_ENGINE` thinking: "ygoa" finds yoga products.
2. **Storefront** (frontend, search box): type a typo and two words that are not next to each other; the HUD shows
   `es` time next to `db`.
3. **Comparison table** above (or `npx tsx ../db/x3/compare.mts` live, ~1 min): typo 11 → 0 empty results,
   marketplace 52 → 6 ms.
4. **Tenant safety**: open `backend/tests/search-es.test.ts`, the two tests "store filter comes from the slug" and
   "an id of another store is dropped by MySQL's store predicate"; run `npx vitest run tests/search-es.test.ts`.
5. **Fallback live**: `docker stop souqly-search-elasticsearch-1`, search again → still 200, `mysql-fallback`; Grafana
   *Search* row shows the fallback bars, Prometheus fires **SearchFallbackActive**; `docker start …` → back to `es`,
   the alert resolves (evidence/x3/fallback_*.md).
6. **Kibana** (127.0.0.1:5601, Dashboards): *Souqly - Search analytics* (searches by engine, the fallback window,
   p95 by engine, top searches and the ones that found nothing), then *Souqly - Orders, 90 days*.
7. **Write-through**: as merchant of store 201, rename a product in the merchant area; search for the new word
   immediately; then restore the demo store.

## Operating it

```bash
# each line from the repository root
(cd ops/search && docker compose up -d)                 # Elasticsearch + Kibana (+ one-shot user setup)
(cd backend && npx tsx ../db/x3/sync.mts full)          # (re)build products, alias swap
(cd backend && npx tsx ../db/x3/sync.mts loop 60)       # incremental safety net
(cd backend && npx tsx ../db/x3/orders.mts load)        # Kibana orders (not between 00:15 and 01:00 UTC)
bash ops/search/kibana/import.sh                        # dashboards from the committed souqly-dashboards.ndjson
                                                        # (to regenerate it: python ops/search/kibana/build_objects.py)
```

To turn Elasticsearch off for the app: `SEARCH_ENGINE=mysql` in `backend/.env`, restart the API (the T01 statements
answer, exactly as measured in T01/T02).
