# X1 · Sharding by tenant (design, 28 Dec 2026)

Status: **design only** (approved 28 Dec with five changes: login routing §2.4, customer-per-store audit §1,
id-type audit §7, one real store §4, no deletion on shard 0 before submission §4). Nothing here has run. Every DDL statement and server command is shown and approved
before it runs (project rules). Writes during tests: store 201 only, `restoreDemo` + `assertGapFree` after.

## 0. Summary

| Decision | Choice |
|---|---|
| Shard key | `store_id` (a store and everything it owns live on exactly one shard) |
| Routing | directory: `shard_map(store_id → shard_id, state, version)` in the global DB, cached in the API (Redis pub/sub invalidation + 5 s TTL), and a **fence row on every shard** that is the final authority for writes |
| Shard 0 | the current primary (`127.0.0.1:3306`), all stores today; also the global DB |
| Shard 1 | new mysqld on the same server, port 3308 (`mysql-shard1.service`), its own binlog, GTID, TLS, least-privilege users |
| Move | online per store: bulk copy while the store works, short write freeze, chunk-checksum delta, verify, flip, delayed cleanup; rollback at every step |
| IDs | per-shard AUTO_INCREMENT ranges (shard k starts at k × 10¹² for BIGINT ids); moved rows keep their ids |
| Checkout | always one shard: a cart is per store by construction (`cart:<storeId>:<userId>`) |
| Admin GMV | scatter-gather in parallel, exact merge in integer cents; shard 0 part keeps the replica + GTID guard |
| Search | Elasticsearch index unchanged (global); MySQL hydration grouped by shard |

What is not claimed: this is not HA (both shards on one host, one failure domain), and the demo moves a few stores,
not a rebalancing of the whole platform. §3.4 says what changes with a second server.

## 1. Tables: global vs tenant-scoped

From the repo (migrations 001–019, `backend/src/sql/*`, the T03 guard test). The base tables came with the dataset and
are not in the repo, so step 1 of the plan (§11) reads their real columns, id types and foreign keys read-only:

```sql
-- read-only, information_schema only (no table data)
SELECT table_name, column_name, column_type, extra FROM information_schema.columns
 WHERE table_schema = 'shopdb_full' AND (column_name IN ('id','store_id','tenant_id','customer_id','order_id','product_id','user_id') OR extra LIKE '%auto_increment%')
 ORDER BY table_name, ordinal_position;
SELECT table_name, constraint_name, column_name, referenced_table_name, referenced_column_name
  FROM information_schema.key_column_usage
 WHERE table_schema = 'shopdb_full' AND referenced_table_name IS NOT NULL ORDER BY table_name;
SELECT table_name, table_rows, ROUND((data_length + index_length) / 1048576) AS mb, auto_increment
  FROM information_schema.tables WHERE table_schema = 'shopdb_full' ORDER BY mb DESC;
```

**Stop conditions of the audit** (any one stops X1 before any DDL, and is reported first):
- An id column (`id`, `*_id`) that is not `BIGINT` where §7 needs a range: reported with its type (§7 has the
  INT plan).
- **A customer tied to more than one store.** The data model says a customer belongs to one store (`customers.store_id`);
  the audit checks that every row that names a customer agrees with it, each statement `EXPLAIN`ed first and run
  only after 01:00 UTC (each is one scan of a big table, 10–40 s):
  ```sql
  -- orders whose store differs from their customer's store (must be 0)
  EXPLAIN FORMAT=TREE SELECT COUNT(*) FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.store_id <> o.store_id;
  -- customers with orders in more than one store (must be 0)
  EXPLAIN FORMAT=TREE SELECT COUNT(*) FROM (SELECT customer_id FROM orders GROUP BY customer_id HAVING COUNT(DISTINCT store_id) > 1) x;
  -- logins, payments, items, events that point across stores (must be 0)
  SELECT COUNT(*) FROM users u JOIN customers c ON c.id = u.customer_id WHERE u.store_id <> c.store_id;
  -- payments and order_items have no store_id (the audit showed it): they reach the store through order_id, so the
  -- checks are their tenant_id against the order's, and an item's product against the order's store
  EXPLAIN FORMAT=TREE SELECT COUNT(*) FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.tenant_id <> o.tenant_id;
  EXPLAIN FORMAT=TREE SELECT COUNT(*) FROM order_items i STRAIGHT_JOIN orders o ON o.id = i.order_id
    STRAIGHT_JOIN products p ON p.id = i.product_id WHERE p.store_id <> o.store_id OR i.tenant_id <> o.tenant_id;
  EXPLAIN FORMAT=TREE SELECT COUNT(*) FROM events e JOIN customers c ON c.id = e.customer_id WHERE e.store_id <> c.store_id;
  ```
  The column names are confirmed by the first query of this section; a statement whose plan is not one scan plus
  primary-key lookups is not run. A non-zero result means a store cannot move alone: stop and decide.

**Audit result (28 Dec, 01:17 UTC, `evidence/x1/audit_2026-12-28T01-17-34.md`, script `db/x1/audit.mts`):** all six
checks are **0** (15–46 s each, one scan plus primary-key lookups). Every row id that moves is `BIGINT UNSIGNED`;
the `INT UNSIGNED` columns are `stores.id`, `tenants.id` and every `store_id`/`tenant_id`, which §7 already covers
(global, issued only by shard 0). No stop condition. The 14 foreign keys are all in place, `fk_orders_store` and
`fk_items_order` included (migrations 012/013 dropped and replaced *indexes*, never a constraint; 014 re-added the
`fk_items_order` index).

| Table | Kind | Lives on | Why |
|---|---|---|---|
| `tenants` | global | shard 0 (master), **reference copy** on every shard | FK target of `stores`; 180 rows, changes rarely |
| `stores` | global | shard 0 (master), **reference copy** on every shard | FK target of every tenant table; login resolves the slug here |
| `shard_map`, `shards` | global (new) | shard 0 only | the directory (§2) |
| `users` (role `admin`, `store_id IS NULL`) | global | shard 0 | the platform admin has no store |
| `users` (merchant, customer) | tenant | the store's shard | `store_id NOT NULL`, FK to `customers` (`fk_users_customer`) must stay local |
| `customers` | tenant | the store's shard | `store_id` (idx_customers_store_created, migration 010) |
| `products` | tenant | the store's shard | `store_id`; `updated_at` (019) feeds the ES sync |
| `orders` | tenant | the store's shard | `store_id`, `UNIQUE (store_id, order_number)` (011) |
| `order_items` | tenant | the store's shard | no `store_id`: the store comes through `order_id` (`fk_items_order`, in place); `fk_items_product` must stay on the same shard |
| `payments` | tenant | the store's shard | no `store_id`: the store comes through `order_id` (`fk_payments_order`) |
| `events` | tenant | the store's shard | `store_id`, partitioned by month (015–018); no FK |
| `store_order_seq` | tenant | the store's shard | one row per store; gap-free numbering must move with the orders |
| `idempotency_keys` | tenant | the store's shard | PK `(store_id, idem_key)`, FKs to users and orders (local) |
| `store_shard_state` | per shard (new) | every shard | the fence (§2.3) |
| `schema_migrations` | per shard | every shard | each shard has its own migration history |

Foreign keys therefore never cross a shard: tenant → tenant (same store, same shard; the audit found no item whose
product is in another store), tenant → `stores`/`tenants`
(reference copy on the same shard). The reference copies are written only by the shard tool (`db/x1/shard1-schema.mts apply`, which also checks them:
upsert all rows from shard 0, compare a checksum); the app never writes `stores` or `tenants` today.

## 2. Routing

### 2.1 Directory (global DB, shard 0)
```sql
-- migration 020 (shown for approval; not run)
CREATE TABLE shards (
  shard_id   TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  name       VARCHAR(32) NOT NULL UNIQUE,          -- 'shard0', 'shard1'; host/port/credentials are in .env, not here
  status     ENUM('active','draining','down') NOT NULL DEFAULT 'active',
  id_base    BIGINT UNSIGNED NOT NULL              -- first AUTO_INCREMENT value of this shard (§7)
) ENGINE=InnoDB;
CREATE TABLE shard_map (
  store_id   INT UNSIGNED NOT NULL PRIMARY KEY,
  shard_id   TINYINT UNSIGNED NOT NULL,
  state      ENUM('active','migrating','readonly') NOT NULL DEFAULT 'active',
  version    INT UNSIGNED NOT NULL DEFAULT 1,      -- bumped on every change; compare-and-set by the mover
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_shard_map_store FOREIGN KEY (store_id) REFERENCES stores (id),
  CONSTRAINT fk_shard_map_shard FOREIGN KEY (shard_id) REFERENCES shards (shard_id)
) ENGINE=InnoDB;
INSERT INTO shards VALUES (0, 'shard0', 'active', 0), (1, 'shard1', 'active', 1000000000000);
INSERT INTO shard_map (store_id, shard_id) SELECT id, 0 FROM stores;   -- 201 rows
```

### 2.2 Cache in the API
- `ShardDirectory` (`backend/src/db/shards.ts`): loads `shard_map` (201 rows) at start, keeps `{shardId, state,
  version}` per store; refresh on a 5 s TTL and immediately on a Redis pub/sub message `souqly:shard_map` (the mover
  publishes `{storeId, version}` after every change). A message with a lower version than the cached one is ignored.
- A cache miss or a down Redis never blocks: the directory is read from shard 0 (indexed PK, one row).
- The cache is a speed-up only. Correctness comes from the fence (§2.3): a stale cache costs one retry, never a write
  to the wrong shard.

### 2.3 The fence (on every shard)
```sql
-- migration 021, on every shard (shown for approval; not run)
CREATE TABLE store_shard_state (
  store_id INT UNSIGNED NOT NULL PRIMARY KEY,
  state    ENUM('active','migrating','incoming','moved') NOT NULL,
  version  INT UNSIGNED NOT NULL,
  moved_to TINYINT UNSIGNED NULL,
  CONSTRAINT fk_sss_store FOREIGN KEY (store_id) REFERENCES stores (id)
) ENGINE=InnoDB;
INSERT INTO store_shard_state (store_id, state, version) SELECT id, 'active', 1 FROM stores;   -- shard 0 only
```
- **Every write transaction** on tenant data starts with
  `SELECT state, version FROM store_shard_state WHERE store_id = ? FOR SHARE` on the shard it writes to (batched into
  the checkout's first round trip, so no extra round trip). `active` → continue; anything else → ROLLBACK and
  `503 STORE_MIGRATING` (`Retry-After: 2`) or, for `moved`, invalidate the cache entry and retry once on `moved_to`.
- The mover sets `migrating` with `UPDATE … WHERE store_id = ?`: it waits for the in-flight write transactions that
  hold the shared lock, and every later write sees `migrating`. This is the freeze, and it does not depend on any
  cache being fresh.
- Single-statement writes outside a transaction (product-view events) become
  `INSERT INTO events (…) SELECT … FROM store_shard_state WHERE store_id = ? AND state = 'active'`: 0 rows while a
  store moves (a view event is best effort).
- Reads during a move keep using the source (the data is there and frozen), so a store stays readable throughout.
- After the flip the source row is `moved`, and the source **refuses reads too**: every tenant request checks the
  fence row of the shard it was routed to (one primary-key read; remembered in the API for 2 s per store and shard,
  and dropped at once by the Redis invalidation). `moved` → the cache entry is refreshed and the request goes to
  `moved_to`. Nothing for that store is ever served from shard 0 again, although its rows stay there until the
  post-submission cleanup (§4). Admin reads honour ownership the same way (§8), and so does the ES sync.

### 2.4 Login: which shard holds the account?
Login already names the store: the body carries `storeSlug` and `email`, and `LOGIN_LOOKUP` reads
`… FROM stores s LEFT JOIN users u ON u.store_id = s.id AND u.email = ? WHERE s.slug = ?`. An email is unique **per
store** (`uq_users_store_email (store_id, email)`), not platform-wide: the same address can be a customer in several
stores, each with its own account. So the route is:
1. `slug → store_id` on the global `stores` (shard 0; cached with the directory);
2. `store_id → shard` from the directory;
3. the unchanged `LOGIN_LOOKUP` on that shard (it has the `stores` reference copy).

A move changes nothing here: neither the slug nor the store id changes, only `shard_map`. Admin login
(`ADMIN_BY_EMAIL`, no store) stays on the global DB. `/me` (`USER_BY_ID … AND u.store_id <=> ?`) runs on the token
store's shard; for the admin, on the global DB.

If Souqly ever offered a login **without** a store (email only), the answer would be a global
`login_directory (email_hash BINARY(32), store_id, PRIMARY KEY (email_hash, store_id))`, one row per account,
`email_hash = SHA-256(lower(email))` (no address in the directory). It maps to `store_id`, not to a shard, so a store
move never touches it; only registration and an email change write it (an outbox row in the shard's transaction,
applied to the directory, so the two databases never need a distributed transaction). Several rows for one email
→ the client picks the store. Not built: today's login does not need it.

## 3. Shard 1: a mysqld on port 3308

### 3.1 Measure first (Moqtada runs these; read-only)
```bash
free -h; nproc; cat /proc/meminfo | grep -E 'MemTotal|MemAvailable|SwapTotal'
systemctl show mysql mysql-replica -p MemoryCurrent -p MemoryMax
ps -o pid,rss,cmd -C mysqld | awk 'NR==1 || /mysqld/ {printf "%s %.0f MiB %s\n", $1, $2/1024, $4}'
sudo mysql -e "SELECT @@innodb_buffer_pool_size/1048576 AS bp_mb, @@max_connections"
df -h /; sudo du -sh /var/lib/mysql /var/lib/mysql-replica /backup
```
### 3.2 Sizes (decided 28 Dec from the §3.1 measurements)
Measured 28 Dec 00:01 UTC: MemTotal 7.56 GiB, **no swap**, `available` 1.83 GiB; primary RSS 4,966 MiB
(`innodb_buffer_pool_size` 4096 MB, no MemoryMax, `max_connections` 151); replica RSS 420 MiB (MemoryMax 1200M);
4 CPUs; disk 77G free (`/var/lib/mysql` 27G, `/var/lib/mysql-replica` 21G, `/backup` 17G).

Worst case = every capped process at its cap and the primary at its peak:

| | with the first idea (replica 1200M, shard 256M/700M) | **chosen** |
|---|---|---|
| primary (no cap: 4 GiB pool + ~0.85 GiB measured overhead + connections) | 5.2 GiB | 5.2 GiB |
| replica `MemoryMax` | 1.17 GiB | **0.78 GiB (800M; pool 384M since 28 Dec 10:55, was 512M)** |
| shard 1 `MemoryMax` | 0.68 GiB | **0.44 GiB (450M; pool 128M, `max_connections` 20)** |
| system (kernel, sshd, node_exporter, nightly mysqldump + gzip) | 0.5 GiB | 0.5 GiB |
| **total of 7.56 GiB** | **7.55 GiB: no margin** | **6.92 GiB: 0.64 GiB margin** |

- Replica: `sudo systemctl set-property mysql-replica MemoryMax=800M` (live, no restart; the unit file in
  `ops/replica/` changes to match). The first estimate was pool 512M + ~140 MiB overhead (RSS 420 MiB with the pool
  not yet full). **That was wrong:** on 28 Dec 10:50 UTC a full-table count filled the pool and the cgroup's OOM
  killer killed the replica (`CONSTRAINT_MEMCG`, anon-rss 815,768 kB, 800M peak). The overhead above a full pool is
  ~285 MiB. systemd restarted the replica (NRestarts 1) and replication continued; the primary was untouched.
  Fix: `SET PERSIST innodb_buffer_pool_size = 384M` (online resize, no restart; MemoryCurrent 357 MiB after).
  New fit: 384M + ~285 MiB ≈ 670 MiB < 800M (≈ 130 MiB margin, estimated from one measurement).
  Evidence: `evidence/x2/replica_oom_2026-12-28.md`. The host total below does not change, because the cap is the same.
- Shard 1: 128M pool is ~10× the moved stores' data (§4), `max_connections` 20, `OOMScoreAdjust=800` (replica 900).
- Order the kernel would kill in: replica, then shard 1; never the primary (`OOMScoreAdjust` 0, by far the largest
  value of useful memory, but lower score than both).
- Disk: shard 1 data + binlogs < 1 GB; 77G free.

### 3.3 The instance (files in `ops/shard1/`, installed like the replica)
- `shard1.cnf`: `port 3308`, `bind_address 127.0.0.1`, `datadir /var/lib/mysql-shard1`,
  `socket /run/mysqld-shard1/mysqld.sock`, `log_error /var/log/mysql/shard1-error.log`, `server_id 3`, `gtid_mode ON`,
  `enforce_gtid_consistency ON`, `log_bin` ON (shard 1 has its own PITR), `binlog_expire_logs_seconds 691200`,
  `require_secure_transport ON` (TLS for every TCP client), `innodb_buffer_pool_size` per §3.2, small buffers as the
  replica, `mysqlx OFF`.
- `mysql-shard1.service`: copy of `mysql-replica.service` with `MemoryMax`, `OOMScoreAdjust=800`,
  `Environment=MYSQLD_PARENT_PID=1` (the 3707 lesson of R5), `Restart=on-failure`.
- AppArmor local lines for the datadir, run dir, log, cnf (same pattern as the replica).
- `--initialize` (random root password written to the error log → `ALTER USER root@localhost IDENTIFIED WITH
  auth_socket`, so root is socket + sudo only, like production).
- Users (passwords generated into the `.env` files as in D5, never displayed; all `REQUIRE SSL`):

| User | Grants on shard 1 | Used by |
|---|---|---|
| `souqly_app` | `SELECT, INSERT, UPDATE, DELETE ON shopdb_full.*` | the API (same name, its own password: `DB_SHARD1_PASSWORD`) |
| `souqly_mover` | `SELECT, INSERT, UPDATE, DELETE ON shopdb_full.*` (also created on shard 0) | `db/x1/move-store.mts` only |
| `souqly_dba` | as on shard 0 (DDL for the shard schema, performance_schema) | migrations, measurements |
| `souqly_monitor` | `PROCESS, REPLICATION CLIENT`, `SELECT ON performance_schema.*`, 3 connections | mysqld_exporter |
| `souqly_backup` | as on shard 0 | nightly dump + binlog copy (§9) |

Schema: the tenant tables are created from `SHOW CREATE TABLE` on shard 0 (same columns, keys, partitions, FKs;
migrations 001–019 included), then `AUTO_INCREMENT = 1000000000000` per table (§7). Shown as one reviewed DDL file.

### 3.4 If shard 1 were another server
- A separate failure domain: the only setup where sharding also limits the blast radius (here a host failure takes
  both shards).
- Private network or WireGuard between app and shards; MySQL never on a public interface; firewall: 3306 only from
  the app hosts. No SSH tunnel per shard in production (the app runs next to the databases).
- TLS with a real CA and `ssl-mode=VERIFY_IDENTITY`; per-host certificates.
- The mover copies over the network (latency ×chunks): two-phase copy matters more; bandwidth throttle.
- Each host has its own backup, binlog copy, off-site pull, exporter and node_exporter; `shards` gains host/port
  (credentials still outside the DB).
- Memory is no longer shared: shard 1 can use a normal buffer pool.

## 4. Moving a store online (shard 0 → shard 1)

Tool: `db/x1/move-store.mts --store <id> --to <shard>` (laptop, through the tunnel, user `souqly_mover`, TLS), with
`--dry-run`, `--rollback`, `--cleanup`. Every step logs a UTC timestamp; the run writes `evidence/x1/move_<store>_<stamp>.md`.
`--rollback` deletes every row of the store on the target, so it is only for a target that held no copy before the
move. It refuses, with no write, when the target is shard 0 or its fence existed before this move (`moved`/`active`,
or `incoming` with version > 1); the preflight refuses a target holding the store's rows without a fence row
(`db/x1/rollback-guard.mts`; local test `db/x1/rehearsal/rollback-guard-test.mts`, 28/28).

| # | Step | Writes for the store | Reads |
|---|---|---|---|
| 0 | preflight: target has the schema and the store in its `stores` copy; target fence row absent or `moved`; source fence `active`; sizes; disk | allowed | allowed |
| 1 | target fence `incoming` (target refuses writes; scatter-gather ignores the target's copy) | allowed | source |
| 2 | **bulk copy** by PK chunks of 2,000 rows, FK order: customers, users, products, store_order_seq, orders, order_items, payments, events, idempotency_keys (`INSERT … ON DUPLICATE KEY UPDATE`, moved rows keep their ids) | allowed | source |
| 3 | **freeze**: `shard_map.state = 'migrating'` (CAS on version) + source fence `migrating` (waits for in-flight writes) | **503 STORE_MIGRATING** | source |
| 4 | **delta**: per table, per chunk of 2,000 ids, `COUNT(*)` + `BIT_XOR(CRC32(CONCAT_WS('#', every column)))` on both sides; a differing chunk is deleted on the target and copied again; ids above the copied max copied | 503 | source |
| 5 | **verify**: per table count + checksum of the whole store on both sides equal; `store_order_seq` equal; `assertGapFree` on the target | 503 | source |
| 6 | **flip**: `shard_map SET shard_id = 1, state = 'active', version = version + 1 WHERE store_id = ? AND version = ?`; target fence `active`; source fence `moved` (`moved_to = 1`); Redis publish | resume on shard 1 | shard 1 |
| 7 | **no deletion before submission.** The source keeps the store's rows, fenced `moved` (no read, no write, not counted). The physical cleanup is a separate step **after the submission** (§4, below) | — | — |

**Downtime per store** = write-freeze window, step 3 → step 6 (reads never stop). Measured twice: by the mover's
timestamps, and from outside by a checkout driver on store 201 (`db/x1/drive.mts`, one checkout every 0.5 s,
records each 503 and the first 201 on shard 1). Expected: store 201 under 1 s; a small real store a few seconds
(delta + verify through the tunnel).

**Rollback**
- Before step 6: source fence back to `active`, `shard_map.state = 'active'`, the target's rows of the store
  deleted (on shard 1 only), target fence row deleted. Nothing changed for the store.
- After step 6: `move-store --store <id> --to 0`. The source still holds every row, so the reverse move is a
  chunk-checksum delta of what changed on shard 1 (for store 201: the checkouts made since), then the same freeze,
  verify and flip.

**Which stores** (decision 28 Dec): store 201 (live writes, the video) and **one** small real store, chosen by the
audit (rows per table for the smallest stores, each count `EXPLAIN`ed first and taken through the
`store_id` indexes: `idx_orders_store_created` (004), `idx_customers_store_created` (010), the events
`(store_id, occurred_at)` index (006)). The real store only gets read traffic.
**Chosen: store 200** (`reid-ferguson-and-sanchez-eu-sho-200`, EUR): the smallest real store (490 orders, 127
customers, 33 products, 1,176 items, 491 payments, 3,583 events), and it has a merchant login and 5 customer logins,
so a login on the moved store can be shown live. Being EUR, the admin GMV for EUR then comes from both shards, which
the scatter-gather comparison checks.

**Cleanup after the submission** (not before Wed 30 Dec; its own approval; outside 00:15–01:00 UTC): only once
shard 1 has a verified dump and a restore drill, delete the moved stores' rows on shard 0 in chunks of 1,000 by
primary key, children first (idempotency_keys, payments, order_items, events, orders, products, users, customers,
store_order_seq); the fence row stays `moved` as a tombstone. Until then shard 0 holds a frozen, fenced copy, which
also makes the rollback a small delta.

## 5. Backend router

- `config`: `SHARDING_ENABLED` (default **false**: nothing below runs, one database as today), `DB_SHARD1_PORT`
  (13308 through the tunnel), `DB_SHARD1_PASSWORD`, `DB_SHARD_POOL_SIZE` (4), `SHARD_DIRECTORY_TTL_MS` (5000).
- Pools per shard and kind: `poolFor(shardId, 'main' | 'batch')` (`db/pool.ts` grows a map; the replica pool stays a
  shard 0 reader).
- **Layer 1 (token)** unchanged: `storeId`, `tenantId`, `customerId` from the JWT only.
- **Layer 2 (middleware)**: `tenantScope()` resolves `shardId` from the directory **for the token's store** and puts
  it in `req.tenant` (`TenantCtx = { storeId, tenantId, shardId }`). Never from the request; the tamper stripping
  stays.
- **Layer 3 (SQL)** unchanged: every tenant statement keeps `store_id = ?`. Repository functions take `TenantCtx` and
  get their pool from `t.shardId`; global statements (tenants, stores, shard_map, admin users) use `globalPool()`.
  The guard test gains a rule: a statement on a tenant table executed through `globalPool()` fails the test (the
  repositories are typed so it does not compile either). A wrong shard returns no rows (404), never another store's.
- Login (`LOGIN_LOOKUP` joins users + stores by slug): slug → store id on the global DB, then the same statement on
  that store's shard (it has the `stores` copy). Admin login: global.
- Transactions (`withTransaction`): run on the tenant's shard; start with the fence (§2.3); a `moved` answer
  invalidates the cache and retries once.
- `restoreDemo`/`assertGapFree`/`snapshotDemo` route through `poolFor(directory(201))`.
- Metrics: `souqly_shard_queries_total{shard}`, `souqly_shard_route_retries_total{reason}`,
  `souqly_shard_store_state{state}`; logs carry `shard`.
- Proof: `npm run proof:isolation` must pass unchanged with store 201 on shard 1.

**Built so far (28 Dec, behind the flag, not deployed):** `backend/src/db/shards.ts` (directory cache with TTL and
Redis invalidation, fence check, pools per shard, GMV scatter-gather with the ownership join); `TenantCtx.shardId`
set by `tenantScope()` from the directory for the token's store, and every tenant repository reads and writes through
`poolFor(t)` (public catalog reads by store id through `poolForStore`); login, `/me` and register find the store by
slug on the global DB, then its shard; `withTransaction({ storeId })` routes, runs the fence first (in the BEGIN
round trip for batch transactions: checkout and order status pay no extra round trip) and reroutes once on `moved`;
the demo helpers (snapshot, `restoreDemo`, `assertGapFree`) use store 201's shard and refuse to restore a fenced
copy. Unit tests: `backend/tests/shards.test.ts`. With the flag off every path is the old one (same pools, same
statements). Single writes outside a transaction (merchant product create/update/stock, cart and product-view events) go
through `fencedWrite`: flag off, the same one statement; flag on, a short batch transaction on the store's shard with
the fence in its BEGIN round trip (same `moved` retry). Marketplace search, ES hydration and the violation owner
lookups read every shard with an ownership join (`store_shard_state.state IN ('active','migrating')`), so the moved
copy kept on shard 0 and an `incoming` copy are never returned; the GMV scatter-gather uses the same rule (the
source keeps owning reads while frozen). The ES write-through reads the store's shard. Tests with a fake two-shard
world: `backend/tests/shards-flag-on.test.ts`.

## 6. Checkout

- A checkout is one local ACID transaction on **one** shard: the cart is per store (`cart:<storeId>:<userId>`) and
  a customer belongs to one store, so a cart can never hold two stores. The T04 rules (lock order, gap-free sequence,
  idempotency, retries) stay exactly as they are, on the store's shard.
- If Souqly ever had a marketplace-wide cart (not today), the design would be: split the cart by store → one
  sub-order per store, each its own local transaction on its shard; a global `checkout_groups` row (group
  idempotency key, status); each sub-order's idempotency key = `sha256(groupKey + storeId)`, so a retry replays the
  committed sub-orders and only runs the missing ones; payment authorised once for the total, captured per
  committed sub-order, voided for a failed one (saga with compensation); the group ends `complete` or `partial` and
  the client sees per-store results. No XA/2PC: a coordinator crash would leave locks held on both shards.

## 7. Global IDs

`orders.id`, `users.id`, `order_id` and `user_id` are `BIGINT UNSIGNED` (migrations 001, 003); the others are
confirmed by the §1 query before anything is created.
- Each shard gets its own AUTO_INCREMENT range: shard k starts at `k × 10¹²` (shard 0 is at ~6.0 × 10⁶ for orders and
  would need ~10¹² orders to reach shard 1's range). Set with `ALTER TABLE … AUTO_INCREMENT = 1000000000000` on
  shard 1's tables at creation; no global setting changes on production (`auto_increment_increment/offset` would
  touch every table of shard 0).
- Moved rows keep their ids (unique, since they leave shard 0 at cleanup and shard 0 never issues them again).
- If the audit shows an `INT` id (as `stores.id` and every `store_id` are: `INT UNSIGNED`, 4.29 × 10⁹), the plan for
  that table:
  - **tables that never get new rows from the app** (`stores`, `tenants`): global, ids issued only by shard 0, so no
    range is needed;
  - **an INT id on a table that moves and grows** (e.g. if `products.id` or `customers.id` is INT): shard 1 starts at
    `2,000,000,000` for UNSIGNED (shard 0 is far below; room for one more shard up to 4.29 × 10⁹), or `1,500,000,000`
    for a signed INT (max 2.147 × 10⁹). Recorded per table in the shard-1 DDL file.
  - Widening the column to BIGINT is the long-term answer, but it rebuilds the table on shard 0 (millions of rows,
    plus every FK that references it): not before the submission.
- JSON and JS stay safe: 10¹² < 2⁵³. Order numbers (`S<store>-<seq>`) are per store and move with
  `store_order_seq`, so they never clash. ES documents use the same ids.

## 8. Cross-shard reads

**Admin GMV** (`/api/admin/reports/daily`): the GMV statement runs on every shard **in parallel**
(`Promise.all`), each restricted to the stores that shard owns by joining its fence table
(`JOIN store_shard_state f ON f.store_id = s.id AND f.state IN ('active','migrating')`), so a store that is mid-move
(rows on both shards) is counted once. Merge: per day, `orders` summed and `gmv` summed in integer cents (DECIMAL
strings, never floats). Response: `days`, plus `shards: [{shard, rows, ms, readFrom}]`.
- Shard 0's part keeps the X2 path: replica when its GTID set covers the primary's (1 s guard), else the primary.
  Shard 1 has no replica: its part reads its primary. The guard is per shard, because GTID sets are per server.
- After the flip the source's fence row is `moved`, so shard 0 (and its replica, which receives the fence change
  through replication) no longer counts the store although its rows are still there.
- No global snapshot: each shard answers as of its own moment (fine for a daily report; stated in the docs).
- A shard down → `503 SHARD_UNAVAILABLE` with the shard named (a partial GMV would be a wrong number).
- Other global reads: tenants, stores, currencies (global DB); `PLATFORM_ANCHOR` = max over shards.

**Search (ES)**: the index is global and keyed by product id, so ranking is unchanged. The MySQL hydration (rows
returned with `store_id = ?`) groups the ids by shard and queries each shard in parallel; the LIKE fallback for the
marketplace runs on every shard with the same LIMIT, then merges and cuts. The incremental sync (`db/x3/sync.mts`,
`products.updated_at`) reads every shard.

## 9. Ops

- **Monitoring**: tunnel `-L 13308:127.0.0.1:3308`; `mysqld-exporter-shard1` (127.0.0.1:9106, `souqly_monitor`, TLS);
  Prometheus job `mysqld-shard1`; Grafana row "Shards": up, QPS, connections, buffer pool, data size per shard, API
  queries per shard, route retries, stores per state.
- **Alerts**: `ShardDown` (`up{job="mysqld-shard1"} == 0 or mysql_up == 0` for 1 m, critical, runbook
  `docs/runbooks/shard.md`), `ShardStoreMigrationStuck` (a store `migrating` for 10 m), `ShardRouteRetriesHigh`.
- **Backup**: `souqly-backup.sh` and `souqly-binlog-copy.sh` take an instance argument (cnf, dump dir
  `/backup/dumps/shard1`, binlog dir `/backup/binlog/shard1`); cron runs shard 1 after shard 0 (small, seconds);
  metrics labelled `instance`; off-site pull includes `shard1/`; a restore drill of shard 1 into a scratch schema.
  Cleanup on shard 0 waits for shard 1's first verified dump.

## 10. Evidence and the video

| Number | How |
|---|---|
| RAM/disk before and after shard 1 | §3.1 commands |
| per store: rows per table, bulk copy rows/s, freeze window (ms), verify time | `move-store` report |
| counts + checksums equal per table | `move-store` step 5 |
| downtime seen by a client | `drive.mts`: 503 window, first success on shard 1 |
| checkout p50/p95 for store 201 on shard 0 vs shard 1 | `npm run measure:checkout` before/after |
| GMV scatter-gather: per shard ms, total ms, parallel vs sequential | report response + `db/x1/gmv-bench.mts` |
| isolation still holds | `npm run proof:isolation` with 201 on shard 1 |
| ShardDown fires/resolves | stop shard 1 for 2 min |
| rollback | move 201 back to shard 0 and forward again, with times |

Live (repeatable, store 201 only, cleanup by moving back + `restoreDemo`):
1. `npx tsx ../db/x1/where.mts --store 201` (directory + both fence rows).
2. `npx tsx ../db/x1/drive.mts --store 201` in one terminal, `npx tsx ../db/x1/move-store.mts --store 201 --to 1` in
   another: the 503 window and the first checkout on shard 1.
3. A checkout from the frontend as a 201 shopper; `where.mts` shows the order on shard 1.
4. Admin GMV with per-shard timings.
5. `move-store --store 201 --to 0` (rollback live).

## 11. Plan (target Mon 28 Dec 16:00 local = 14:00 UTC)

| # | Step | Who | Est. |
|---|---|---|---|
| 1 | Read-only audit after 01:00 UTC (§1: columns, id types, FKs, sizes; customer-per-store checks with EXPLAIN first); pick the one small real store; **stop and report** on any stop condition | me | 30 min |
| 2 | Server measurements (§3.1); choose sizes | Moqtada | 10 min |
| 3 | `ops/shard1/` files; local rehearsal of the instance in Docker | me | 30 min |
| 4 | Install shard 1 on the server: cnf, unit, AppArmor, initialize, root → auth_socket, TLS check (commands shown) | Moqtada | 30 min |
| 5 | Users on shard 1 + `souqly_mover` on shard 0 (D5 method, nothing displayed) | both | 20 min |
| 6 | Schema on shard 1 (DDL file from `SHOW CREATE TABLE`, AUTO_INCREMENT bases) + reference copy of tenants/stores; migrations 020/021 on shard 0 (shown first) | me, after approval | 40 min |
| 7 | Backend router (§5) + tests; diff shown before commit | me | 2 h 30 |
| 8 | `move-store`, `where`, `drive`, `sync-ref`; rehearsal on two local containers (move, rollback, cleanup, concurrent checkouts) | me | 1 h 30 |
| 9 | Monitoring: tunnel, exporter, job, alerts, Grafana row | me | 30 min |
| 10 | Backup of shard 1 (scripts with an instance argument, cron), first dump | Moqtada + me | 30 min |
| 11 | Live on the server: move 201 under load, checks, then the one real store (copy, verify, flip; no deletion on shard 0), scatter-gather, ShardDown, rollback demo | both | 1 h |
| 12 | Evidence, docs, master plan | me | 30 min |

Total ≈ 9 h of work. Cut lines if behind, in this order: the real store (201 only); the two-phase copy (freeze
first, then copy: fine for 201's size); backup automation (manual dump of shard 1 documented instead). The router,
the fence, the move with rollback, scatter-gather and ShardDown are never cut.

## 12. Risks

| Risk | Mitigation |
|---|---|
| Memory: a third mysqld on a host with ~1.7 GiB available | measured (§3.1); sized in §3.2: replica 800M, shard 1 128M pool / 450M cap, 0.64 GiB margin; OOMScoreAdjust order; replica stoppable |
| Routing regression leaks or loses tenant data | fence + typed pools + guard test rule + `proof:isolation` on shard 1 |
| Stale directory cache | the fence decides; `moved` → one retry; cleanup only after 30 s |
| Double counting in GMV during a move | ownership join on the fence table |
| Real store's data deleted from shard 0 | no deletion before the submission; fenced `moved` instead; cleanup after a shard-1 dump, drill and approval |
| A customer or row that spans stores | audit stop condition before any DDL |
| Unknown id types / FKs in the base tables | step 1 audit before any DDL |
| Deadline (Tue 29 23:59) | target Mon 16:00, cut lines above |
| Backup window | no move, copy or cleanup in 00:15–01:00 UTC; the mover refuses to start in it |
