# Souqly backend

Express + TypeScript API on `shopdb_full` (raw SQL with mysql2, no ORM). Full docs come with later phases;
this is the setup that works today (phases 1–5: skeleton, ops endpoints, auth and tenant isolation, catalog,
search, the shopper's orders, cart and checkout).
API contract: [docs/api.md](../docs/api.md) · transactions (T04): [docs/transactions.md](../docs/transactions.md) · isolation design and evidence: [docs/tenant-isolation.md](../docs/tenant-isolation.md).

## Setup (Windows)

1. Node 20+ (tested on 22). In `backend/`: `npm install`.
2. `copy .env.example .env` and fill in `DB_PASSWORD` (souqly_app) and `JWT_SECRET` (≥ 32 chars:
   `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`), and `DEMO_PASSWORD`
   (password of the seeded demo accounts; tests and `proof:isolation` log in with it).
3. Open the SSH tunnel (keep the window open): `ssh -p 443 -N -L 13306:127.0.0.1:3306 dbadmin@<server>`.
4. Start Docker Desktop, then from the repo root: `docker compose -f ops/docker-compose.yml up -d` (Redis).

## Commands

| Command                                                 | What it does                                                                                                        |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `npm run db:ping`                                       | `SELECT 1` + server version through the tunnel, as `souqly_app`                                                     |
| `npm run dev`                                           | API with reload on http://localhost:4000                                                                            |
| `npm test`                                              | vitest: unit + integration tests on the real server (demo store only; skipped with a message if the tunnel is down) |
| `npm run proof:isolation`                               | tenant isolation proof: 18 attack/control cases, table + `evidence/tenant-isolation/<time>/`                        |
| `npm run measure:login`                                 | login latency over 20 logins, DB round trip, bcrypt cost → `evidence/perf/`                                         |
| `npm run measure:checkout`                              | checkout p50/p95 over 20 checkouts on the demo store (cleans up) → `evidence/perf/`                                 |
| `npm run demo:t04`                                      | T04: committed checkout, forced rollback, idempotent replay with row counts → `evidence/t04/`                       |
| `npm run typecheck` / `npm run lint` / `npm run format` | strict TS / ESLint / Prettier                                                                                       |

## Ops endpoints

| Endpoint            | Meaning                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`       | process liveness (no dependencies)                                                                                                     |
| `GET /health/db`    | `SELECT 1` through the pool, server version, pool counters, replica placeholder; 503 if down                                           |
| `GET /health/redis` | Redis `PING`; 503 if down                                                                                                              |
| `GET /metrics`      | Prometheus: `http_request_duration_seconds{route,method,status_code}`, `db_pool_connections`, `db_query_timeouts_total`, Node defaults |

## Error shape

Every error: `{"error":{"code","message","requestId"[,"details"]}}`; the same id is in the `X-Request-Id`
header and in every log line. MySQL 3024 (the `MAX_EXECUTION_TIME` hint fired) → `503 QUERY_TIMEOUT`;
tunnel down → `503 DB_UNAVAILABLE`.

## Timing headers

Every response carries `X-Response-Time` and `Server-Timing: db;dur=…;desc="N queries", app;dur=…, total;dur=…`
(`middleware/timing.ts`, `lib/dbClock.ts`): `db` is wall time with a query in flight, parallel queries
counted once. The request log line has the same `ms`, `dbMs` and `queries` fields.

## Known slow endpoints (expected until T02, no index or cache added on purpose)

T01 baseline numbers (`evidence/t01/before/top10.md`, database time only):

| Endpoint                          | Statement          | T01 avg / p95   | Why                                                              |
| --------------------------------- | ------------------ | --------------- | ---------------------------------------------------------------- |
| `GET /api/me/recently-viewed`     | recently_viewed    | 27.6 s / 28.8 s | full scan of `events` (44M rows, PK only)                        |
| `GET /api/me/orders/:orderNumber` | order_by_number    | 0.9 s / 4.2 s   | `orders` index has `store_id` only; big stores scan their orders |
| `GET /api/search`                 | search_marketplace | 70 ms / 126 ms  | `LIKE '%q%'` scans all 60K products                              |

Every app statement carries `MAX_EXECUTION_TIME(120000)`: a runaway query becomes `503 QUERY_TIMEOUT`, never a hang.
The app's SQL equals `db/t01/queries.js` (`tests/t01-parity.test.ts` fails otherwise).
