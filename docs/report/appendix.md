<!--
Appendix of the final report. Final file: DB102-Final-01-Souqly-Appendix.pdf. Sources in HTML comments, as in the report.
-->

# Souqly: Appendix

DB102 Advanced Database Systems · Final Project · companion to `DB102-Final-01-Souqly.pdf`

## A. The data, counted exactly

The report's first draft said "about 68 million rows". The figure came with our first project notes (initial commit,
14 Dec) and no file records how it was obtained. Its per-table numbers (5.7 M orders, 13.2 M order items, 5.8 M
payments, 1.49 M customers) are all below the exact counts, by up to 1.2 M rows. That is how InnoDB's
`information_schema.tables.table_rows` behaves: an estimate from sampled index pages. They add up to about 70.2 M,
so even the total did not match them. The exact counts below are `COUNT(*)` on 19 Dec. They were taken on the restored copy of the PITR drill and compared
with production up to the same maximum id. They include demo store 201, which then had 7 orders.

| Table | Estimate (`table_rows`, 28 Dec) | Exact (`COUNT(*)`, 19 Dec) | Original import |
|---|---|---|---|
| tenants | 180 | 181 | 180 |
| stores | 200 | 201 | 200 |
| customers | 1,489,997 | 1,500,006 | 1,500,000 |
| products | 59,842 | 60,013 | 60,000 |
| orders | 5,958,721 | 6,000,007 | 6,000,000 |
| order_items | 14,341,856 | 14,395,930 | 20,371,864 together |
| payments | 5,796,909 | 5,975,947 | (with order_items) |
| events | 43,286,581 | 43,999,992 original rows (T06 verify) | 43,999,992 |
| **total** | ≈ 70.9 M | | **71,932,236** |

<!-- estimates: evidence/x1/audit_2026-12-28T01-17-34.md; exact: evidence/t07/pitr_2026-12-19.md (D3); events: evidence/t06/verify_2026-12-18T18-08-22.md -->

**How the columns relate.**
- The import total, 71,932,236 rows, is the course data set as delivered.
- Every exact count is the import count plus demo store 201: 1 tenant, 1 store, 6 customers, 13 products and 7 orders.
- order_items + payments on 19 Dec = 20,371,877. That is 13 rows more than the import, which matches the items
  and payments of the 7 demo orders.

**Not counted in the 71.9 M.**
- `events_old`: the unpartitioned copy of `events` kept after T06 (≈ 44 M rows; outside the nightly dump).
- The fenced copies of stores 200 and 201 on the other shard (X1): a few thousand rows.

**No new counts on 28 Dec.** A count on the replica that day triggered the incident below; the 19 Dec numbers are
exact and enough.

**X2 incident, 28 Dec 10:50 UTC.** An exact count on the replica filled its 512M pool. The process reached its 800M
cgroup cap, and the kernel killed it inside the cgroup:
- `CONSTRAINT_MEMCG`, anon-rss 815,768 kB, `oom_score_adj` 900;
- systemd restarted it (`NRestarts` 1) and replication continued with 0 lag;
- the primary was not touched.

The overhead above a full pool was ~285 MiB, not the ~140 MiB we had sized. The pool went to 384M online
(`SET PERSIST`, no restart): 384M + ~285 MiB ≈ 670 MiB, under 800M. One event shows the cap and the OOM priority
reduce the risk to the primary; it is not a guarantee. <!-- evidence/x2/replica_oom_2026-12-28.md; docs/sharding.md §3.2 -->

<div style="page-break-before: always"></div>

## B. The full schema

![Souqly ERD: 15 tables; solid lines are foreign keys, dashed lines are links without a constraint](../erd/erd.svg)

*All 15 tables and every column, exported from the server (`docs/erd.md`, `db/schema/souqly_final_schema.sql`).
Solid lines: the 17 foreign keys. Dashed: the 10 links in the original data without a constraint.*

<div style="page-break-before: always"></div>

## C. X1 details

### C.1 What the rehearsal found

Before touching the server we rehearsed the move on two local MySQL 8.4 containers. They held the real rows of
stores 201 and 200, and the real API ran against them with sharding on. Three shoppers checked out the whole time,
and we checked every order afterwards. We simulated a failure after each of the five stages, each followed by a
rollback, did a full move, and moved with the API's directory cache left stale on purpose. Every scenario ended with
no order lost or duplicated and the numbering gap-free. A real move froze writes for 184 ms.

The rehearsal also found four bugs in our move tool. Each one would have broken the live move:

1. **JSON columns.** The driver library turns the JSON column `events.properties` into an object, and the copy wrote
   it back as the text `[object Object]`. Now JSON is copied as text.
2. **No snapshot during the copy.** A checkout between copying `orders` and copying `order_items` would bring items
   whose order was not copied, and the foreign key stops the move. Now the whole copy reads one consistent snapshot.
3. **The delta deleted changed rows before copying them again.** Every checkout changes a product's stock, so the
   tool deleted products that order items still point to, and the foreign key refused it. Now changed rows are
   updated in place and only rows that are gone are deleted, children first.
4. **The delta assumed every table has an `id`.** It stopped on `store_order_seq`, whose key is `store_id`, and left
   the store frozen until we ran the rollback (which worked). Now rows are compared by each table's real primary key.

It also found two gaps in the API, both fixed with tests: the 503 during a move had no `Retry-After` header, and a
cart change could count twice when retried (see Limitations).
<!-- evidence/x1/rehearsal_2026-12-28.md, evidence/x1/drive_2026-12-28T02-0*_rehearsal_*.md, evidence/x1/move_201_2026-12-28T02-06-51_rehearsal.md -->

### C.2 The rollback guard (final audit)

`move-store --rollback` deletes every row of the store on the target. That is right only when the target held no
copy before the move. On 28 Dec the move back of store 201 to shard 0 stopped at its first write (missing grants).
A rollback there would have deleted the store's original rows on shard 0, so we unfroze the store by hand.

**The guard** (`db/x1/rollback-guard.mts`). The rollback now refuses, and writes nothing, in three cases:
- the target is shard 0, the original home of every store;
- the target fence is `moved` or `active`;
- the target fence is `incoming` with version > 1. A fresh fence is created with version 1, and an earlier fence row
  gets version + 1.

The move's preflight also refuses a target that has rows of the store but no fence row (a leftover). So
"version 1" always means "created by this move".

**Local test** (`db/x1/rehearsal/rollback-guard-test.mts`): two fresh MySQL 8.4 containers with a synthetic store,
never the server. Result: **28/28 PASS**.
- The rule on 6 fence shapes.
- 0 → 1 to a fresh target, stopped after the copy: rollback allowed, partial copy deleted, shard 0 untouched.
- A leftover row on shard 1 without a fence: the move refuses to start.
- A full 0 → 1 move, then the move back stopped while frozen: rollback refused, all rows on shard 0 kept, nothing
  written.
- After a hand unfreeze and a completed move back, 0 → 1 again (shard 1 holds the old copy): rollback refused, the
  copy on shard 1 kept.

<!-- evidence/x1/rollback_guard_local_2026-12-28T11-03-03.md -->

## D. Frontend performance details

Lighthouse 12 on six shop pages (production build):

| Setting | Accessibility | Best practices | Performance |
|---|---|---|---|
| Desktop | 100 | 100 | 99–100 |
| Mobile (simulated slow 4G) | 100 | 100 | 88–90, up from 83–87 |

What raised the mobile score:
- route chunks fetched with the page;
- compressed assets;
- notifications loaded on first use;
- a static first-paint bar.

What still limits it is the size of the main bundle on that simulated network. Measured unthrottled, the same
pages show their first paint in about 0.2 s. <!-- evidence/frontend/lighthouse/{before,after}/summary.md -->

## E. Evidence index

Every important number in the report, the file it comes from, and the command that produces it again.

**Where commands run.** Commands marked `backend/` or `db/` run from that folder, with the SSH tunnel open
(13306 primary, 13307 replica, 13308 shard 1). The suffixes and kinds below say how each command behaves:

- **Writes:** writes only to demo store 201 and restores it afterwards (`restoreDemo` + `assertGapFree`).
- **Server:** run on the server by the admin (sudo).
- **Heavy:** a long full-table read. Don't run it while recording or between 00:15 and 01:00 UTC.
- **Read-only:** reads only, nothing written.

### E · Data and schema

| Number in the report | Evidence | Re-run |
|---|---|---|
| 71.9 M rows imported; orders 6,000,007, order_items 14,395,930, payments 5,975,947, customers 1,500,006, products 60,013 (19 Dec, incl. demo store 201) | `evidence/t07/pitr_2026-12-19.md` (D3) | Server: `souqly-restore-drill.sh --verify-only --from <copy>` (exact `COUNT(*)` per table on the restored copy). Heavy |
| events 43,999,992 (original rows, every month verified) | `evidence/t06/verify_2026-12-18T18-08-22.md` | `db/`: `node t06/copy-events.js --verify`. Heavy |
| `table_rows` estimates (orders 5,958,721 …) are below the exact counts; "68 M" has no recorded source | `evidence/x1/audit_2026-12-28T01-17-34.md` (estimates) | `backend/`: `npx tsx ../db/x1/audit.mts`. Read-only |
| 15 tables, 17 FKs; schema loads into an empty MySQL 8.4 | `evidence/schema/empty_db_load_2026-12-28.md` | `docker run mysql:8.4`, then load `db/schema/souqly_final_schema.sql` (steps in the evidence file) |
| ERD | `docs/erd/erd.svg` (full), `docs/erd/erd-core.svg` (report) | `python docs/erd/make-erd-core.py`; full: `docs/erd.md` |

### E · Isolation, T01, T02

| Number | Evidence | Re-run |
|---|---|---|
| Isolation 18/18 PASS | `evidence/tenant-isolation/2026-12-18T13-59-14/report.md` | `backend/`: `npm run proof:isolation`. Writes |
| `events` 86 % of measured time; rank 1 at 17.6 s, 176 M rows examined | `evidence/t01/before/root_causes.md`, `evidence/t01/app_before_2026-12-18T14-24-00/top10.md` | `backend/`: `npm run load:test`, then `db/`: `npm run t01:collect` (before T02 only: the indexes now exist) |
| Recently viewed 25,384.7 → 0.7 ms (44,000,002 → 53 rows) and the other 5 indexes | `evidence/t02/summary.md`, `evidence/t02/<key>/summary.md` | `db/`: `node t02/bench.js <key> before|after` |
| DB time 246.8 s → 7.7 s; recently viewed p95 21.2 s → 211 ms | `evidence/t02/load_compare.md` | `db/`: `node t02/compare.js <before> <after>` |
| Covering index on `order_items` reverted (+597 MB, no gain) | `evidence/t02/decisions.md`, `evidence/t02/revert_items_covering/summary.md` | `db/`: `node t02/bench.js` (the saved plans are in the folder) |

### E · T04, T05

| Number | Evidence | Re-run |
|---|---|---|
| Commit / declined → ROLLBACK / idempotent replay | `evidence/t04/demo_2026-12-18T00-15-04.txt` | `backend/`: `npm run demo:t04`. Writes |
| Race: 50 buyers, 20 units → 20 sold, 30 × 409, stock 0, PASS × 3 | `evidence/t05/README.md`, `evidence/t05/race_2026-12-19T12-19-07.md` | `backend/`: `npm run t05:race`. Writes |
| Deadlock 20/20 with opposite order, 0 with ascending order | `evidence/t05/deadlock_2026-12-19T12-17-13.md` | `backend/`: `npm run t05:deadlock`. Writes |
| Isolation levels: RC/RR correct; naive RMW oversells 30; SERIALIZABLE 271 deadlocks | `evidence/t05/isolation_2026-12-19T12-18-06.md` | `backend/`: `npm run t05:isolation`. Writes |
| Checkout p50 517.3 ms, p95 539.2 ms | `evidence/perf/checkout_2026-12-18T21-18-27.txt` | `backend/`: `npm run measure:checkout`. Writes |

### E · T06, T07, T09

| Number | Evidence | Re-run |
|---|---|---|
| 33 partitions, 43,999,992 rows copied in 367 s, 26/26 months equal, swap lock ~0.85 s | `evidence/t06/notes.md` | `db/`: `node t06/copy-events.js --verify`; swap: `node t06/partition-exchange.js` (prints only) |
| One-month report 7.24 s → 1.18 s warm (25.7 → 1.72 s cold), 1 of 33 partitions | `evidence/t06/measure_month_2026-12-18T19-28-03.md` | `db/`: `node t06/measure-month.js 2026-06`. Heavy (the unpartitioned side scans 44 M rows) |
| Off-site copy 200 files, 6.72 GiB, 0 checksum errors | `evidence/t07/offsite_pull_2026-12-19.md` | laptop: `ops/backup/offsite-pull.sh` |
| PITR: RTO 1288 s (restore 1285 + replay 3), 7 orders (seed + 3 + 3), 12 prices repaired | `evidence/t07/pitr_2026-12-19.md` | `backend/`: `npx tsx ../db/t07/pitr-demo.mts before|mistake|...`. Server: `souqly-pitr-find.sh`, `souqly-restore-drill.sh`. Writes |
| `binlog_row_image = FULL` puts the 0 back | `evidence/t07/pitr_row_image_local_2026-12-19.txt` | local containers (steps in the file) |
| Binlog purge after `GTID_SUBSET` = 1; expiry 8 days | `evidence/t07/binlog_purge_2026-12-27.md` | Server (sudo mysql) |
| Alerts fired/resolved: deadlocks 15:42:23 → 15:44:11; MySQLDown 15:52:23 → 15:59:17 | `evidence/t09/README.md`, `evidence/t09/alerts_2026-12-19.jsonl` | `ops/monitoring/`: `docker compose up -d`; deadlocks: `npm run t05:deadlock`; MySQLDown: close the tunnel |

### E · X1, X2, X3/X4

| Number | Evidence | Re-run |
|---|---|---|
| Move 201 → 1: freeze 9.5 s, 119 checkouts, 0 lost/duplicated, 25 × 503 with `Retry-After`, longest gap 10.8 s | `evidence/x1/move_201_2026-12-28T08-31-09.md`, `evidence/x1/drive_2026-12-28T08-30-52_live.md` | `backend/`: `npx tsx ../db/x1/drive.mts --seconds 60` and `npx tsx ../db/x1/move-store.mts --store 201 --to 1`. Writes |
| Move 200 → 1: freeze 6.2 s, 490 orders, verify equal | `evidence/x1/move_200_2026-12-28T08-34-51.md` | not repeated (real store; its old copy stays fenced on shard 0) |
| Move back 201 → 0: freeze 8.2 s; replica equal | `evidence/x1/move_201_2026-12-28T10-00-48.md`, `evidence/x1/live/` | grant / move / revoke cycle: `docs/report/video-script.md` checklist |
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

### E · Frontend

| Number | Evidence | Re-run |
|---|---|---|
| 24 / 24 pages within target (warm; one cold admin call over) | `evidence/frontend/timings.md` | `frontend/`: Playwright suites, then `node e2e/timings-summary.mjs` |
| Lighthouse desktop 99–100, mobile 88–90, a11y/BP 100 | `evidence/frontend/lighthouse/{before,after}/summary.md` | `frontend/`: `npm run build`, `npx vite preview --port 4173`, `node e2e/lighthouse.mjs after` |

### E · Final checks (28 Dec)

| Number | Evidence | Re-run |
|---|---|---|
| Same idempotency key + other body → 422; two concurrent requests, one key → one order | `evidence/final/final_checks_2026-12-28.md` | `backend/`: `npx vitest run tests/cart-checkout.test.ts -t "idempotent replay\|double click"`. Writes |
| Inactive or deleted product never returned (ES, hydrate, fallback) | `evidence/final/final_checks_2026-12-28.md` | `backend/`: `npx vitest run tests/search-es.test.ts`. Read-only |
| Secrets in git history: 0 of 17 local values found | `evidence/final/final_checks_2026-12-28.md` | method in the file (values never printed) |
