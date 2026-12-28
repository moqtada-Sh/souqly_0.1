<!--
DRAFT of the final report. Final file: DB102-Final-01-Souqly.pdf (max 10 A4 pages).
Every number below comes from a file in the repo; the source is named in an HTML comment next to it
(comments do not appear in the PDF). Do not add a number without its evidence file.
-->

# Souqly

**A multi-tenant e-commerce platform on one large MySQL database**

DB102 Advanced Database Systems · Final Project · Arab American University · Fall 2026

**Team:** Moqtada Shehadeh · Batool AbuYaman · Masa AbuLawi

**Repository:** https://github.com/moqtada-Sh/souqly_0.1 · **Appendix:** `DB102-Final-01-Souqly-Appendix.pdf`

## 1. Overview

Souqly is a marketplace where many independent stores (tenants) sell to their own customers. Shoppers browse,
search, fill a cart and check out; merchants manage products, orders and customers and see a sales dashboard; a
platform admin sees every store's daily sales (GMV) per currency.

The point of the project is the database, not the shop. We ran the application against a realistic data set and
measured, explained and fixed what was slow or unsafe, one course topic at a time. Every claim in this report can be
reproduced live from the repository: each number names the evidence file it comes from.

**The data** (schema `shopdb_full`, MySQL 8.4.13, buffer pool 4 GB): **71.9 million rows imported**: 180 tenants,
200 stores, 1.5 M customers, 60 K products, 6.0 M orders, 14.4 M order items, 6.0 M payments and 44.0 M events
(4.1 GB). These are exact counts (`COUNT(*)`, 19 Dec). An earlier draft said "68 M", a figure carried over from
our first project notes with no measurement behind it; its per-table numbers were low, like InnoDB's `table_rows`
estimates. The unpartitioned copy of `events` (another 44 M rows, T06) is not counted. See appendix A.
<!-- evidence/t07/pitr_2026-12-19.md (D3: orders 6,000,007, order_items 14,395,930, payments 5,975,947, customers 1,500,006, products 60,013, incl. demo store 201); evidence/t06/verify_2026-12-18T18-08-22.md (43,999,992 events) -->
All writes in tests, measurements and demos go to one demo store (id 201) and are removed afterwards
(`restoreDemo` + `assertGapFree`), so the real data stays as it was.

## 2. Architecture and stack

```mermaid
flowchart LR
  B[Browser<br/>React] -->|HTTPS / JSON| API[Express API<br/>TypeScript]
  API -->|carts, sessions| R[(Redis)]
  API -->|souqly_app<br/>raw SQL, placeholders| P[(MySQL 8.4 primary<br/>shopdb_full)]
  API -->|admin GMV report only<br/>GTID guard| RP[(MySQL replica<br/>port 3307)]
  P -->|GTID replication, TLS| RP
  API -->|stores moved to shard 1, X1| S1[(MySQL shard 1<br/>port 3308)]
  API -->|search ids| ES[(Elasticsearch)]
  P -->|nightly dump + binlog copy| BK[/backup + off-site copy/]
  PR[Prometheus · Alertmanager · Grafana] -.->|exporters| P
  PR -.-> RP
  PR -.-> API
  K[Kibana] -.-> ES
```

| Layer | What we used |
|---|---|
| Database | MySQL 8.4.13 on the course server `db102-souqly`, reached through an SSH tunnel (~100 ms per round trip) |
| Backend | Node.js, Express, TypeScript, `mysql2` with raw SQL and `?` placeholders (no ORM), zod validation, JWT |
| Cache / session | Redis (carts and sessions only, never query results) |
| Frontend | React (shop, merchant and admin areas, English and Arabic) |
| Search | Elasticsearch, with Kibana dashboards (X3, X4) |
| Operations | Prometheus, Alertmanager, Grafana, mysqld_exporter, node_exporter; nightly `mysqldump` + binlog copy; replica |

Two MySQL users: `souqly_app` for the application only (no DDL rights), `souqly_dba` for measurements and
operations. The application never uses the DBA account.

### Tenant isolation in three layers

1. **The token.** The store and tenant of a request come only from the verified JWT. Store or tenant ids sent in the
   path, query, body or headers are removed, and a mismatch is logged as `param_tampering`.
2. **The middleware.** `tenantScope()` builds a frozen tenant context from the token; repository functions on
   tenant tables must receive it (a typed `StoreId` that cannot be built from request input).
3. **The SQL.** Every statement on a tenant table carries `store_id = ?`, checked by a test over all SQL text.
   Cross-store access returns 404 (never 403, which would confirm the id exists) and writes a violation log line.

The proof script runs 18 attack and control cases (other store's product and order, other customer's order,
parameter tampering, login with another store's slug, forged, `alg: none` and expired tokens): **18/18 PASS**.
<!-- evidence/tenant-isolation/2026-12-18T13-59-14/report.md -->

## 3. T01 — Finding the slow queries

**Problem.** Before changing anything we needed to know which statements cost the most, and why.

**What we did.** We ran the application's real statement mix (`db/t01/queries.js`) as a load test (20 rounds, 4
workers) and ranked statements by total time from `performance_schema` digests. For each of the ten worst we read
`EXPLAIN ANALYZE` with six questions (full scan? which index? rows examined per row returned? sort or temp table?
join order? estimate vs actual?).

**Findings.**
- The `events` table (44 M rows, primary key only) took **86 % of the measured time**: three statements, nine calls,
  each a full scan of 44 M rows to return 5–2,737 rows. <!-- evidence/t01/before/root_causes.md -->
- Rank 1, "recently viewed": average **17.6 s**, 176 M rows examined for 37 rows sent.
  <!-- evidence/t01/app_before_2026-12-18T14-24-00/top10.md -->
- On `orders` every tenant query used only the `store_id` foreign-key index, so cost grew with the store's size
  (tenant skew): a single order lookup had p95 4.2 s in a big store. <!-- evidence/t01/before/root_causes.md -->
- Where there was no index the optimizer's estimates were far off (59,386 estimated vs 6 actual).

## 4. T02 — Indexes, before and after

**What we did.** One index per migration, each measured before and after on the same statements and arguments
(median of warm runs), with its write cost and size. <!-- evidence/t02/summary.md -->

| Index | Statement (largest store) | Before | After | Rows examined |
|---|---|---|---|---|
| `events (store_id, customer_id, …)` | recently viewed | 25,384.7 ms | 0.7 ms | 44,000,002 → 53 |
| `events (store_id, occurred_at, …)` | merchant funnel | 954.9 ms | 39.5 ms | 5,277,466 → 64,681 |
| `orders (store_id, status, created_at)` | orders by status | 991.8 ms | 1.6 ms | 719,360 → 50 |
| `orders (store_id, created_at, status, total)` | dashboard KPIs | 931.1 ms | 34.1 ms | 719,310 → 37,665 |
| `orders (created_at)` | admin daily GMV | 924.5 ms | 127 ms | 6,000,031 → 324,912 |
| `customers (store_id, created_at)` | merchant customers | 345.1 ms | 1 ms | 180,050 → 50 |

<!-- evidence/t02/summary.md -->

Write cost stayed small (for example order insert 0.475 → 0.486 ms). Over the full load test the total database
time fell from **246.8 s to 7.7 s**, and every endpoint met its target; recently viewed went from p95 21.2 s to
211 ms client side. <!-- evidence/t02/load_compare.md -->

**Decisions and discoveries.**
- A covering index on `order_items` (+597 MB) gave no measurable gain; we first misread it (the optimizer's choice
  flipped between runs after `ANALYZE TABLE` resampled statistics), corrected the reading from the saved plans, and
  reverted it. <!-- evidence/t02/decisions.md -->
- `(store_id, created_at)` is not redundant next to `(store_id, created_at, status, total)`: InnoDB appends the
  primary key to every secondary index, so only the shorter one gives the `(created_at, id)` order a stable keyset page
  needs (store 1: 719,360 rows read and a filesort without it). <!-- evidence/t02/decisions.md -->
- FULLTEXT for the marketplace search was postponed to X3: it changes the meaning of the search (whole words), and the
  LIKE search already met its target. <!-- evidence/t02/decisions.md -->

## 5. T04 — The checkout transaction

**Problem.** A checkout writes five tables (order, items, payment, event, idempotency key), lowers stock and takes the
next gap-free order number. It must be all or nothing, and a repeated request must not create a second order.

**What we did.** One transaction (READ COMMITTED), products locked `FOR UPDATE` in ascending id order, a per-store
sequence row for the order number, an idempotency key per request, and retries on deadlock (1213) or lock-wait
timeout (1205) that re-run the whole transaction. Over the tunnel the statements are sent in a few multi-statement
batches (5 round trips per checkout).

**Result** (live demo on store 201): <!-- evidence/t04/demo_2026-12-18T00-15-04.txt -->
1. Committed checkout → `S201-00000001`, rows appear in all 5 tables, stock 100 → 98 / 99.
2. Payment declined after the order was written → 402, ROLLBACK: 0 new rows, stock unchanged; the order number used
   inside the transaction is not lost (numbers stay gap-free).
3. Same idempotency key again → the first order is returned (`replayed=true`), nothing written twice.

## 6. T05 — Concurrency

**What we did.** Three scripts on store 201, each restored afterwards. <!-- evidence/t05/README.md -->

- **Race:** 50 buyers for 20 units of one product through the real checkout: 20 succeed, 30 get 409, stock ends at 0,
  numbers gap-free, 0 gave up. Repeated 3 times, PASS ×3. <!-- evidence/t05/README.md (race_2026-12-19T12-19-07.md) -->
- **Deadlock:** two transactions locking the same rows in opposite order: 20 / 20 deadlocks; with the fixed
  (ascending id) lock order: 0. Retries make every checkout commit. <!-- evidence/t05/README.md (deadlock_2026-12-19T12-17-13.md) -->
- **Isolation:** the real checkout is correct at READ COMMITTED and REPEATABLE READ (20 sold, 30 refused, stock 0,
  PASS at both). A naive read-modify-write (read stock, then write stock − 1) sells 50 of 20 units at both levels
  (30 oversold, 49 lost updates). At SERIALIZABLE it stays consistent but turns into a deadlock storm: 271 deadlocks,
  11 sold, 39 buyers gave up.
  <!-- evidence/t05/isolation_2026-12-19T12-18-06.md -->

**Discovery.** The tunnel's ~100 ms round trip keeps locks open longer and widens race windows; it changes the
timings (checkout p50 3–4 s while 50 buyers queue on one row) but not the counts, because the locks decide the
outcome. <!-- evidence/t05/README.md -->

## 7. T06 — Partitioning `events`

**What we did.** We built a copy of `events` partitioned by month (33 partitions), copied 43,999,992 rows in 367 s in
resumable chunks, verified every month (count, sum of ids, checksum of all columns: 26/26 equal), added the two T02
indexes online, and swapped the tables with a write lock held about 0.85 s. <!-- evidence/t06/notes.md -->

**Result.** <!-- evidence/t06/notes.md; evidence/t06/measure_month_2026-12-18T19-28-03.md; evidence/t06/measure_swap_2026-12-18T19-19-57.md -->

| Query | Unpartitioned | Partitioned | Partitions read |
|---|---|---|---|
| Platform report, one month (no store filter) | 7.24 s warm (25.7 s cold), 44.0 M rows | **1.18 s** warm (1.72 s cold), 2.15 M rows | 1 of 33 |
| Merchant funnel, store 1 (index already narrows) | 45.5 ms | 42.0 ms | 8 of 33 |
| Recently viewed (no date filter) | 0.75 ms | 1.84 ms | 33 of 33 |

**Decision.** Partitioning wins for date-bounded reads that no index narrows (6.1× warm, 15× cold); it does not help,
and can cost a little, when an index already narrows the read. Its main value here is operational: old months can be
dropped or archived per partition. The unpartitioned table is kept until after submission.

## 8. T07 — Backup and point-in-time recovery

**What we did.** A nightly `mysqldump` (00:30 UTC) with its binlog position, a copy of every binlog every 15 minutes
to `/backup`, checksums, a 7-day retention, and an off-site copy pulled to a laptop (200 files, 6.72 GiB,
0 checksum errors). <!-- evidence/t07/offsite_pull_2026-12-19.md -->

**Targets.** RPO ≤ 15 minutes: binlogs are copied off the data directory every 15 minutes, so losing the server
loses at most the binlog not yet copied. RTO ≤ 30 minutes: a full dump restore takes about 20 minutes, plus the
replay and the checks.

**PITR drill** (store 201): three checkouts, then a mistake (`UPDATE products SET price = 0` for the store), then three
more checkouts that had to survive. We found the bad transaction in the binlog (`binlog.000300:6440–8456`), restored
the dump into a scratch database and replayed every binlog except that transaction. **RTO 1288 s (restore 1285 s +
replay 3 s), within the 30-minute target.** All 7 orders were there (the seed order `S201-00000001`, the 3 before
the mistake and the 3 after it), but 3 of the 12 prices were still 0. <!-- evidence/t07/pitr_2026-12-19.md -->

**Discovery.** With `binlog_row_image = FULL`, the stock updates of the checkouts after the mistake log the whole row,
and that row already had price 0: replaying them put the 0 back. We repaired production from the bad transaction's own
before-images instead: 12 rows changed, exactly the prices of the snapshot taken 6 s before the mistake, the 6 orders
around it kept: **no data lost in this drill** (one drill, 12 rows of one demo store; it shows the method works,
not that no loss can ever happen). <!-- evidence/t07/pitr_2026-12-19.md; evidence/t07/pitr_row_image_local_2026-12-19.txt -->

**Binlog retention.** Binlogs older than every dump used disk and served no restore. We purged up to the oldest kept
dump's binlog after checking the replica already had everything (`GTID_SUBSET` = 1), and set the expiry to 8 days
(longer than the 7-day dump retention). <!-- evidence/t07/binlog_purge_2026-12-27.md -->

## 9. T09 — Monitoring and alerts

**What we did.** Prometheus, Alertmanager and Grafana with mysqld_exporter, node_exporter on the server (loopback
only, through the tunnel), API metrics and backup metrics; a "Souqly Health" dashboard and alert rules checked with
`promtool`. <!-- evidence/t09/README.md -->

**Alerts that really fired and resolved:** real InnoDB deadlocks from the T05 script (firing 15:42:23, resolved
15:44:11), database unreachable when we closed the tunnel (MySQLDown 15:52:23 → 15:59:17), and exporters missing
before setup. <!-- evidence/t09/README.md; evidence/t09/alerts_2026-12-19.jsonl -->

**Discovery.** When the laptop's Docker stopped, the API went down together with the Prometheus that should have
alerted on it: nothing fired. Monitoring that runs next to what it watches cannot see that failure; we added a
heartbeat ("watchdog") alert and a runbook note. <!-- evidence/t09/README.md -->

## 10. X1 — Sharding

The shard key is `store_id`: a store and everything it owns live on exactly one shard. Shard 0 is the existing
primary; shard 1 is a second mysqld on the same server (port 3308, its own binlog, GTID, TLS and least-privilege
users). This is about capacity, not availability: both shards share one host.

**Routing.** A directory table `shard_map (store_id → shard_id, state, version)` on shard 0 says where each store
lives. The API caches it for 5 s. A fence row on every shard (`store_shard_state`) has the final say for writes: a
write that reaches a copy fenced `moved` is refused, the API drops its cache and retries once on the new shard.
Checkout stays one transaction on one shard, because a cart belongs to one store. Each shard issues ids from its own
range (shard 1 starts at 10¹²), and moved rows keep theirs. The admin GMV report reads both shards in parallel and
merges the sums in integer cents.

**Moving a store** (`db/x1/move-store.mts`) runs in six stages:
1. Mark the target copy incoming.
2. Bulk-copy the store's rows from one consistent snapshot while the store keeps selling.
3. Freeze writes; the store answers 503 with `Retry-After`.
4. Re-copy only the chunks whose checksums differ.
5. Verify counts, checksums and gap-free numbering on both sides.
6. Flip the directory.

A rollback exists at every stage. The old copy stays on shard 0, fenced, until after the submission.

**Turning it on changed nothing.** With the flag on and every store still on shard 0, the results matched the flag
off:
- the checkout demo and the isolation proof (18/18);
- checkout latency (p50 about 500 ms either way);
- GMV in every currency, to the cent (for example ILS 13,721,025.38 over 107,156 orders).

The test suite passed in both modes (287/287 off; 283 on, plus 4 tests that only run with the flag off).
<!-- evidence/x1/flag_on_regression/suite_flag_off_after_subscriber_fix.txt, suite_flag_on_after_subscriber_fix.txt -->

**The live moves (28 Dec).** We first fixed a bug found just before the move: the API never subscribed to the
directory's Redis invalidation channel (its connection inherited "no offline queue"). On the live API after the fix,
a test publish reached one subscriber and the cache reloaded. <!-- evidence/x1/subscriber_check_2026-12-28.md -->

| | Store 201 (demo, USD) | Store 200 (real, EUR) |
|---|---|---|
| Traffic during the move | 3 shoppers checking out non-stop | reads only |
| Rows copied | 36 orders, 102 events | 490 orders, 1,176 items, 3,583 events |
| Write freeze | 9.5 s | 6.2 s |
| Verify (count + checksum, 9 tables) | all equal | all equal |

During the 201 move the shoppers completed 119 checkouts with no order lost or duplicated, and gap-free numbers
(S201-00000002 to S201-00000120). The 25 checkouts that reached the frozen store got 503 with `Retry-After`, and
their retries with the same idempotency key succeeded. The longest gap without a successful checkout was 10.8 s.
The 84 orders placed after the flip have ids from 10¹², so they came from shard 1.

After both moves:
- merchants and the shopper log in on the moved stores;
- the admin GMV is the same to the cent in all four currencies, although 32 of store 200's EUR orders are now read
  from shard 1;
- the old copies stay on shard 0, fenced `moved` (no deletion before submission).

The driver's orders were then removed from shard 1 (`restoreDemo`, gap-free).

For the video, store 201 was moved back to shard 0 (freeze 8.2 s, every table equal, replica equal afterwards).
This direction runs with no checkout traffic. An order placed on shard 1 during the move would carry an id from
10¹², and copying it to shard 0 would push shard 0's id counter into shard 1's range.

The first attempt stopped at its first write, by design: on shard 0 the mover may only change the fence and the
directory, never a store's rows. It ran after a grant limited to that one move, which was revoked straight after.
We did not use the tool's rollback for that stop: written for a target with no earlier copy, it would have deleted
the store's whole copy on shard 0. The rollback now refuses, writing nothing, when the target held a copy before the
move (shard 0, or a target fenced `moved` earlier). A local test in both directions passed 28/28 (appendix C). <!-- evidence/x1/move_back_201_stopped_2026-12-28.md, evidence/x1/move_201_2026-12-28T10-00-48.md,
     evidence/x1/mover_grants_after_revoke_2026-12-28.md, evidence/x1/rollback_guard_local_2026-12-28T11-03-03.md -->
<!-- evidence/x1/drive_2026-12-28T08-30-52_live.md, evidence/x1/move_201_2026-12-28T08-31-09.md,
     evidence/x1/move_200_2026-12-28T08-34-51.md, evidence/x1/live/ -->

**Why the freeze took seconds, not the 184 ms of the rehearsal.** During the freeze, the delta and verify stages run
small checksum queries one after another, table by table (delta 6.4 s, verify 1.8 s for store 201). Locally each took under 1 ms; through the tunnel each costs a
~100 ms round trip. Running the mover on the server itself would bring the freeze back under a second.

**Monitoring.** Shard 1 has its own exporter and a `ShardDown` alert. We stopped the exporter for two minutes: the
alert fired after 84 s and resolved 24 s after the exporter came back. <!-- evidence/x1/sharddown_drill_2026-12-28.md -->

**Rehearsal.** Before the server, the move ran on two local MySQL 8.4 containers with the real rows of stores 201
and 200, three shoppers checking out non-stop, a simulated failure after each stage (each followed by a rollback),
and a stale directory cache on purpose: no order lost or duplicated, a 184 ms freeze, and four mover bugs found and
fixed before the live move (appendix C). <!-- evidence/x1/rehearsal_2026-12-28.md -->

## 11. X2 — Replica with GTID and lag

**What we did.** Turned on GTID online (no restart), cloned the primary into a second mysqld on the same host with the
CLONE plugin (53 s), and started GTID auto-position replication over TLS. The replica is read-only
(`super_read_only`), capped in memory (800M) and the first process the OOM killer would pick. This lowers the risk
to the primary; it does not remove it (the primary has no cap). This is replication, not high availability: there is
no automatic failover and both servers share one host. <!-- evidence/x2/replica_server_2026-12-20.md; evidence/x2/gtid_online_2026-12-19.md -->

**Lag** (commit on the primary → applied on the replica, same host clock, 40 real checkouts): **p50 3.6 ms, p95
7.9 ms, max 53.4 ms**; bursts of 5 concurrent checkouts 3.0–4.2 ms behind. <!-- evidence/x2/lag_2026-12-24T21-58-02.md -->

**Read/write split.** Only the admin GMV report reads the replica. Before reading, the API asks the replica to wait
until it has applied the GTID set the primary had when the request started (`WAIT_FOR_EXECUTED_GTID_SET`, at most
1 s), so the report includes every transaction committed before the request; if the replica is late, the primary
answers. Same statement: primary 398 ms,
replica 201 ms. Reports from the replica had a median of 515 ms; with the replica stopped they fell back to the primary
at a median of 1552 ms (max 1799 ms), still under the 2 s target. <!-- evidence/x2/replica_server_2026-12-20.md (R7.3, R7.4) -->

**Trade-off: consistency for about 200 ms.** The guard costs two round trips before the report runs: reading the
primary's GTID set, and the wait on the replica (about 100 ms when the replica is already caught up). Measured on
28 Dec, warm: ILS 866.9 ms, EUR 614.2 ms, INR 452.7 ms, against 615.1, 397.0 and 228.0 ms when the report read the
primary directly. The statement itself takes the same time on both servers (ILS 524–537 ms on the primary, 525–561 ms
on the replica). We chose this: an admin report consistent with the primary as of the request's start, still under its 2 s target
when warm, in exchange for about 200 ms. <!-- evidence/x2/gmv_report_after_x2_b8_2026-12-28.md; evidence/frontend/timings.md -->

**A real incident (28 Dec, 10:50 UTC).** An exact row count on the replica filled its pool, and the kernel killed
the replica inside its own cgroup (`CONSTRAINT_MEMCG`, 800M peak). systemd restarted it, replication continued
with 0 lag, and the primary was not touched. The overhead above the pool was larger than we had sized, so the pool
went from 512M to 384M online. One event is evidence that the cap and the OOM priority reduce the risk to the
primary, not a guarantee. <!-- evidence/x2/replica_oom_2026-12-28.md -->

**Alerts proved:** ReplicaNotRunning (applier stopped) and ReplicaLagHigh (a 60 s delayed replica) each fired and
resolved; ReplicaDown fired once by accident before its exporter existed. <!-- evidence/x2/replica_server_2026-12-20.md (R7.4) -->

## 12. X3 and X4 — Elasticsearch and Kibana

**Problem.** `title LIKE '%word%'` cannot use an index (leading `%`) and finds nothing for typos or for two words
that are not next to each other.

**What we did.** Elasticsearch ranks and returns product ids; MySQL still returns the rows, with the `store_id`
predicate kept, so isolation does not depend on the search engine. If Elasticsearch is slow or down, the API falls back
to the old LIKE statement. Products stay in sync through a write-through on every change plus a periodic incremental
sync (`products.updated_at`, migration 019, added with `ALGORITHM=INSTANT`).

**Result** (server time, p50): <!-- evidence/x3/compare_2026-12-19T16-59-45.md -->

| Scope | Query set | MySQL LIKE | Elasticsearch | Zero results MySQL → ES |
|---|---|---|---|---|
| Marketplace | word (12) | 52.1 ms | 6.0 ms | 0 → 0 |
| Marketplace | typo (12) | 51.7 ms | 3.0 ms | 11 → 0 |
| Marketplace | two words, not adjacent (6) | 50.6 ms | 7.0 ms | 6 → 0 |
| In store | typo (12) | 6.8 ms | 4.0 ms | 11 → 0 |

**Fallback drill:** we stopped Elasticsearch for about 4 minutes under traffic: **226 requests, every one 200**; the
SearchFallbackActive alert fired and resolved. <!-- evidence/x3/fallback_2026-12-19.md -->

**X4 (Kibana):** two dashboards, search analytics and orders of the last 90 days.
<!-- evidence/x3/kibana_search_analytics_2026-12-19.png; evidence/x3/kibana_orders_90d_2026-12-19.png -->

## 13. Schema and ERD

The database has **15 tables**.

| Group | Tables |
|---|---|
| Original data set (8) | `tenants`, `stores`, `customers`, `products`, `orders`, `order_items`, `payments`, `events` |
| Added by Souqly (4) | `users` (logins), `store_order_seq` (gap-free order numbers, T04), `idempotency_keys` (one order per checkout request), `schema_migrations` |
| Added for X1 (3) | `shards` and `shard_map` (the directory), `store_shard_state` (the fence on each shard) |

Of the original tables, only `events` changed shape: it was rebuilt with monthly partitions (T06). There are 17
foreign keys. The full ERD (appendix B) also shows, dashed, 10 links that the original data carries without a
constraint (for example `events.store_id`).

The complete schema is `db/schema/souqly_final_schema.sql`, exported from the server (read-only). It contains every
table, the partitions and the indexes, in foreign-key order. Loaded into an empty MySQL 8.4 with foreign-key checks
on, it ran without an error. The one warning comes from `tinyint(1)` in the original `products` table.
<!-- evidence/schema/empty_db_load_2026-12-28.md; docs/erd.md -->

**Migrations 012 and 013 removed indexes, not foreign keys.**
- 012 replaced the index behind `fk_orders_store` with `(store_id, created_at)`; the constraint stays.
- 013 dropped the index behind `fk_items_order` so a covering index would be used instead. It gained nothing and
  cost 298 MB, so 014 put the index back.

Both constraints are in the exported schema.

![Souqly core ERD](../erd/erd-core.svg)

*Core ERD: keys and the columns this report uses. Solid lines are foreign keys; dashed lines and "no FK" are links in
the data without a constraint; "FK stores" is a foreign key to `stores.id`, written on the row instead of drawn.
The full ERD (15 tables, every column) is in appendix B.*

## 14. Performance against the targets

Every page of the final build was timed (median of 5 loads, real API, database through the tunnel): **24 / 24 pages
meet their target when warm**. One cold call does not: the first admin report after the API starts took 2.5 s
against 2 s (Limitations). <!-- evidence/frontend/timings.md -->

| Area | Example | Server time | Target |
|---|---|---|---|
| Shop | store page | 205.6 ms | 1 s |
| Shop | search | 251.1 ms | 2 s |
| Merchant | dashboard, largest store | 595.5 ms | 2 s |
| Admin | GMV report, 44 stores (from the replica, after X2) | 866.9 ms (615.1 ms before X2) | 2 s |

<!-- evidence/frontend/timings.md (after-X2 rows); evidence/x2/gmv_report_after_x2_b8_2026-12-28.md -->

Checkout (20 checkouts, 3 lines each): **p50 517.3 ms, p95 539.2 ms** against a 1 s target, about 5 round trips of
~100 ms each through the tunnel. <!-- evidence/perf/checkout_2026-12-18T21-18-27.txt -->

Lighthouse 12 on six shop pages: accessibility and best practices 100, performance 99–100 on desktop and 88–90 on
mobile (simulated slow 4G, up from 83–87); details in appendix D. <!-- evidence/frontend/lighthouse/{before,after}/summary.md -->

## 15. Security

- **Least privilege.** The application user has no DDL rights; the DBA user is never used by the app; monitoring,
  backup, replication and clone each have their own user with only what they need.
- **Tenant isolation** in three layers, proved 18/18 (section 2).
- **No secrets in the repository.** Passwords live in git-ignored `.env` files; generated SQL with passwords is
  git-ignored and deleted after use. When a password was printed once in a session output, we rotated it before use
  and changed our masking to a check that fails if any secret-shaped value remains.
  <!-- evidence/x2/replica_server_2026-12-20.md (incident) -->
- **D5, password rotation.** The application and DBA passwords were 3 and 4 characters; we replaced them with
  48-hex-character passwords (192 bits). Each account changed its own password over TLS
  (`ALTER USER CURRENT_USER() … REPLACE …`), so only the hash reached the binlog and the replica; the old passwords were
  then refused on both servers. No value appeared in any output, command line or committed file.
  <!-- evidence/d5/mysql_passwords_2026-12-27.md -->
- **Network.** MySQL listens on loopback only and is reached through SSH; we opened SSH on port 443 as well because
  the university network blocks port 22. <!-- evidence/x2/ssh_port443_2026-12-20.md -->
- **Binlog purge** (section 8) limits how much history sits on the server, without breaking recovery.

## 16. Limitations

- **One server.** The primary, the replica (and the shard, X1) share one host with 7.6 GB of RAM and no swap. The
  replica shows replication, not high availability: no automatic failover, and a host failure takes everything down.
  Memory caps and OOM priorities lower the risk to the primary but do not guarantee it: on 28 Dec the replica was
  OOM-killed inside its cap and the primary was unaffected (section 11), which is one event, not a proof.
- **The tunnel.** About 100 ms per database round trip is inside every client-side number; server-side times are
  reported next to them.
- **Monitoring runs on a laptop.** It cannot see an outage of the laptop itself (section 9).
- **The first admin report after a restart is over its target.** The first ILS report after the API started took
  2.5 s (target 2 s): the replica pool opens its TLS connections and the replica's small buffer pool (512 MB then, 384 MB since 28 Dec; sized
  so it cannot hurt the primary) does not yet hold the pages. From the second call on it is under 1 s. A warm-up call
  at start-up would hide this; we did not add one, and we show it as measured.
  <!-- evidence/x2/gmv_report_after_x2_b8_2026-12-28.md -->
- **Cart events lost during a store move.** Adding to the cart first changes the cart in Redis, then writes an
  `add_to_cart` row to MySQL. During the write freeze of a move (6–10 s through the tunnel) that row is refused. We now keep
  the cart change, answer normally and drop the event (logged), because failing the request would make a retry add
  the item twice. So a few `add_to_cart` events can be missing from the analytics for that store. A stronger fix
  (future work) is to check the store's state before changing Redis, or to give cart changes an idempotency key like
  checkout has. <!-- evidence/x1/rehearsal_2026-12-28.md; backend/tests/x1-retry.test.ts -->
- **Shard 1 has no replica.** With sharding on, the admin GMV report asks every shard. Shard 0's part still reads
  the replica behind the GTID guard; shard 1 has no replica, so its part reads shard 1's primary. The report shows
  where each part was read (`readFrom.shards`). <!-- evidence/x1/flag_on_regression/ -->
- **Not built:** a sales summary table for "top products" (the remaining slow part of the dashboard), FULLTEXT in
  MySQL (replaced by Elasticsearch), the deletion of the unpartitioned `events` copy (after submission).

## 17. Contributions

| Member | Contributions |
|---|---|
| Moqtada Shehadeh | |
| Batool AbuYaman | |
| Masa AbuLawi | |
