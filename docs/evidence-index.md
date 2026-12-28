# Evidence index

Every important number in the report, the file it comes from, and the command that produces it again.

**Where commands run.** Commands marked `backend/` or `db/` run from that folder, with the SSH tunnel open
(13306 primary, 13307 replica, 13308 shard 1). The suffixes and kinds below say how each command behaves:

- **Writes:** writes only to demo store 201 and restores it afterwards (`restoreDemo` + `assertGapFree`).
- **Server:** run on the server by the admin (sudo).
- **Heavy:** a long full-table read. Don't run it while recording or between 00:15 and 01:00 UTC.
- **Read-only:** reads only, nothing written.

## Data and schema

| Number in the report | Evidence | Re-run |
|---|---|---|
| 71.9 M rows imported; orders 6,000,007, order_items 14,395,930, payments 5,975,947, customers 1,500,006, products 60,013 (19 Dec, incl. demo store 201) | `evidence/t07/pitr_2026-12-19.md` (D3) | Server: `souqly-restore-drill.sh --verify-only --from <copy>` (exact `COUNT(*)` per table on the restored copy). Heavy |
| events 43,999,992 (original rows, every month verified) | `evidence/t06/verify_2026-12-18T18-08-22.md` | `db/`: `node t06/copy-events.js --verify`. Heavy |
| `table_rows` estimates (orders 5,958,721 …) are below the exact counts; "68 M" has no recorded source | `evidence/x1/audit_2026-12-28T01-17-34.md` (estimates) | `backend/`: `npx tsx ../db/x1/audit.mts`. Read-only |
| 15 tables, 17 FKs; schema loads into an empty MySQL 8.4 | `evidence/schema/empty_db_load_2026-12-28.md` | `docker run mysql:8.4`, then load `db/schema/souqly_final_schema.sql` (steps in the evidence file) |
| ERD | `docs/erd/erd.svg` (full), `docs/erd/erd-core.svg` (report) | `python docs/erd/make-erd-core.py`; full: `docs/erd.md` |

## Isolation, T01, T02

| Number | Evidence | Re-run |
|---|---|---|
| Isolation 18/18 PASS | `evidence/tenant-isolation/2026-12-18T13-59-14/report.md` | `backend/`: `npm run proof:isolation`. Writes |
| `events` 86 % of measured time; rank 1 at 17.6 s, 176 M rows examined | `evidence/t01/before/root_causes.md`, `evidence/t01/app_before_2026-12-18T14-24-00/top10.md` | `backend/`: `npm run load:test`, then `db/`: `npm run t01:collect` (before T02 only: the indexes now exist) |
| Recently viewed 25,384.7 → 0.7 ms (44,000,002 → 53 rows) and the other 5 indexes | `evidence/t02/summary.md`, `evidence/t02/<key>/summary.md` | `db/`: `node t02/bench.js <key> before|after` |
| DB time 246.8 s → 7.7 s; recently viewed p95 21.2 s → 211 ms | `evidence/t02/load_compare.md` | `db/`: `node t02/compare.js <before> <after>` |
| Covering index on `order_items` reverted (+597 MB, no gain) | `evidence/t02/decisions.md`, `evidence/t02/revert_items_covering/summary.md` | `db/`: `node t02/bench.js` (the saved plans are in the folder) |

## T04, T05

| Number | Evidence | Re-run |
|---|---|---|
| Commit / declined → ROLLBACK / idempotent replay | `evidence/t04/demo_2026-12-18T00-15-04.txt` | `backend/`: `npm run demo:t04`. Writes |
| Race: 50 buyers, 20 units → 20 sold, 30 × 409, stock 0, PASS × 3 | `evidence/t05/README.md`, `evidence/t05/race_2026-12-19T12-19-07.md` | `backend/`: `npm run t05:race`. Writes |
| Deadlock 20/20 with opposite order, 0 with ascending order | `evidence/t05/deadlock_2026-12-19T12-17-13.md` | `backend/`: `npm run t05:deadlock`. Writes |
| Isolation levels: RC/RR correct; naive RMW oversells 30; SERIALIZABLE 271 deadlocks | `evidence/t05/isolation_2026-12-19T12-18-06.md` | `backend/`: `npm run t05:isolation`. Writes |
| Checkout p50 517.3 ms, p95 539.2 ms | `evidence/perf/checkout_2026-12-18T21-18-27.txt` | `backend/`: `npm run measure:checkout`. Writes |

## T06, T07, T09

| Number | Evidence | Re-run |
|---|---|---|
| 33 partitions, 43,999,992 rows copied in 367 s, 26/26 months equal, swap lock ~0.85 s | `evidence/t06/notes.md` | `db/`: `node t06/copy-events.js --verify`; swap: `node t06/partition-exchange.js` (prints only) |
| One-month report 7.24 s → 1.18 s warm (25.7 → 1.72 s cold), 1 of 33 partitions | `evidence/t06/measure_month_2026-12-18T19-28-03.md` | `db/`: `node t06/measure-month.js 2026-06`. Heavy (the unpartitioned side scans 44 M rows) |
| Off-site copy 200 files, 6.72 GiB, 0 checksum errors | `evidence/t07/offsite_pull_2026-12-19.md` | laptop: `ops/backup/offsite-pull.sh` |
| PITR: RTO 1288 s (restore 1285 + replay 3), 7 orders (seed + 3 + 3), 12 prices repaired | `evidence/t07/pitr_2026-12-19.md` | `backend/`: `npx tsx ../db/t07/pitr-demo.mts before|mistake|...`. Server: `souqly-pitr-find.sh`, `souqly-restore-drill.sh`. Writes |
| `binlog_row_image = FULL` puts the 0 back | `evidence/t07/pitr_row_image_local_2026-12-19.txt` | local containers (steps in the file) |
| Binlog purge after `GTID_SUBSET` = 1; expiry 8 days | `evidence/t07/binlog_purge_2026-12-27.md` | Server (sudo mysql) |
| Alerts fired/resolved: deadlocks 15:42:23 → 15:44:11; MySQLDown 15:52:23 → 15:59:17 | `evidence/t09/README.md`, `evidence/t09/alerts_2026-12-19.jsonl` | `ops/monitoring/`: `docker compose up -d`; deadlocks: `npm run t05:deadlock`; MySQLDown: close the tunnel |

## X1, X2, X3/X4

| Number | Evidence | Re-run |
|---|---|---|
| Move 201 → 1: freeze 9.5 s, 119 checkouts, 0 lost/duplicated, 25 × 503 with `Retry-After`, longest gap 10.8 s | `evidence/x1/move_201_2026-12-28T08-31-09.md`, `evidence/x1/drive_2026-12-28T08-30-52_live.md` | `backend/`: `npx tsx ../db/x1/drive.mts --seconds 60` and `npx tsx ../db/x1/move-store.mts --store 201 --to 1`. Writes |
| Move 200 → 1: freeze 6.2 s, 490 orders, verify equal | `evidence/x1/move_200_2026-12-28T08-34-51.md` | not repeated (real store; its old copy stays fenced on shard 0) |
| Move back 201 → 0: freeze 8.2 s; replica equal | `evidence/x1/move_201_2026-12-28T10-00-48.md`, `evidence/x1/live/` | on the server `ops/shard1/shard0-mover-moveback.sql`, then `backend/`: `npx tsx ../db/x1/move-store.mts --store 201 --to 0`, then `ops/shard1/shard0-mover-revoke.sql` |
| Rehearsal freeze 184 ms; 4 mover bugs | `evidence/x1/rehearsal_2026-12-28.md` | `backend/`: `npx tsx ../db/x1/rehearsal/setup.mts`, then the scenarios in the file |
| `--rollback` guard: 28/28 in both directions | `evidence/x1/rollback_guard_local_2026-12-28T11-03-03.md` | `backend/`: `npx tsx ../db/x1/rehearsal/rollback-guard-test.mts` (local containers only) |
| Flag on = flag off: suite 287/287 off, 283 + 4 skipped on; GMV equal to the cent | `evidence/x1/flag_on_regression/` | `backend/`: `npm test` with `SHARDING_ENABLED` unset, then `=true` |
| ShardDown fired after 84 s, resolved 24 s after | `evidence/x1/sharddown_drill_2026-12-28.md` | stop the shard 1 exporter for 2 minutes |
| Lag p50 3.6 ms, p95 7.9 ms, max 53.4 ms | `evidence/x2/lag_2026-12-24T21-58-02.md` | `backend/`: `npx tsx ../db/x2/lag.mts`. Writes |
| GMV: replica 866.9 ms vs primary 615.1 ms (ILS, warm); cold 2.5 s | `evidence/x2/gmv_report_after_x2_b8_2026-12-28.md` | `backend/`: `npx tsx ../db/x2/compare-report.mts` (read-only); timings through the API |
| Fallback to the primary with the replica stopped: median 1552 ms | `evidence/x2/replica_server_2026-12-20.md` (R7.3, R7.4) | Server: stop `mysql-replica`, call the report |
| Replica OOM inside its cgroup, restarted, pool 512M → 384M | `evidence/x2/replica_oom_2026-12-28.md` | not reproduced on purpose |
| Search p50 52.1 → 6.0 ms; typos 11 → 0 zero-result queries | `evidence/x3/compare_2026-12-19T16-59-45.md` | `backend/`: `npx tsx ../db/x3/compare.mts`. Read-only |
| Fallback drill: 226 / 226 requests 200 | `evidence/x3/fallback_2026-12-19.md` | `docker stop souqly-search-elasticsearch-1` under traffic |

## Frontend

| Number | Evidence | Re-run |
|---|---|---|
| 24 / 24 pages within target (warm; one cold admin call over) | `evidence/frontend/timings.md` | `frontend/`: Playwright suites, then `node e2e/timings-summary.mjs` |
| Lighthouse desktop 99–100, mobile 88–90, a11y/BP 100 | `evidence/frontend/lighthouse/{before,after}/summary.md` | `frontend/`: `npm run build`, `npx vite preview --port 4173`, `node e2e/lighthouse.mjs after` |

## Final checks (28 Dec)

| Number | Evidence | Re-run |
|---|---|---|
| Same idempotency key + other body → 422; two concurrent requests, one key → one order | `evidence/final/final_checks_2026-12-28.md` | `backend/`: `npx vitest run tests/cart-checkout.test.ts -t "idempotent replay\|double click"`. Writes |
| Inactive or deleted product never returned (ES, hydrate, fallback) | `evidence/final/final_checks_2026-12-28.md` | `backend/`: `npx vitest run tests/search-es.test.ts`. Read-only |
| Secrets in git history: 0 of 17 local values found | `evidence/final/final_checks_2026-12-28.md` | method in the file (values never printed) |
