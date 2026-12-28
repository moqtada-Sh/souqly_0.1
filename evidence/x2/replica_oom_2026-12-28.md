# X2 · real incident: the replica was OOM-killed inside its cgroup (28 Dec 2026, 10:50 UTC)

## What happened
- **Trigger:** during the final audit, an exact row count on the replica (port 3307, as `souqly_dba`). The session
  ran `SELECT COUNT(*)` on `tenants`, `stores`, `users`, `products`, `customers` and `orders` (6,000,001 rows, 4.0 s).
  It was on `payments` (about 6M rows) when the connection was lost. Each count was preceded by `EXPLAIN`. These full
  scans filled the replica's buffer pool (512M) for the first time since it was sized.
- **Kernel / systemd (reported by Moqtada from the server):**
  ```
  10:50:24 mysql-replica.service: The kernel OOM killer killed some processes in this unit
  mysql-replica.service: Failed with result 'oom-kill'
  mysql-replica.service: ... 800M memory peak
  mysql-replica.service: Scheduled restart job, restart counter is at 1
  Started mysql-replica.service
  dmesg: oom-kill:constraint=CONSTRAINT_MEMCG ... Killed process 1752761 (mysqld) anon-rss:815768kB, oom_score_adj:900
  ```
  `NRestarts=1`.
- **Seen from the client side:** the replica's `Uptime` was 8 s right after the drop. After the restart:
  Replica_IO_Running Yes, Replica_SQL_Running Yes, lag 0, no error. The primary was not touched (`Uptime` 274,284 s).
  The tunnel stayed up.

## What this shows
- `CONSTRAINT_MEMCG`: the OOM was **inside the replica's cgroup** (`MemoryMax=800M`). It was not host-wide memory
  pressure. The kernel killed only the replica's mysqld; the primary and shard 1 were not affected.
- `Restart=on-failure` brought the replica back, and replication continued from its GTID position (relay_log_recovery ON).
- This is **one real event**. It shows that the cap and the OOM priority (`OOMScoreAdjust=900`) reduce the risk to
  production. It does not prove that production can never be hit: a host-wide shortage could still involve the
  primary, which has no cap.

## Root cause
- §3.2 assumed the replica's overhead above its pool was ~140 MiB, because RSS was 420 MiB with the pool not yet full.
- The kill shows `anon-rss` 815,768 kB (≈ 797 MiB) with a full 512M pool, so the real overhead under a full scan is
  ≈ 285 MiB.
- 512M pool + ≈ 285 MiB overhead is more than the 800M cap.

## Fix (Moqtada, on the replica, no restart)
```sql
SET PERSIST innodb_buffer_pool_size = 402653184;   -- 384M
```
```
bp_mb 384.0000
Innodb_buffer_pool_resize_status: Completed resizing buffer pool at 261228 10:55:42.
Replica_IO_Running: Yes / Replica_SQL_Running: Yes / Seconds_Behind_Source: 0 / no errors
MemoryCurrent=374112256   (≈ 357 MiB)
```
- New fit: 384M + ≈ 285 MiB ≈ 670 MiB, under the 800M cap with ≈ 130 MiB margin. This is an estimate from one
  measurement and has not been re-tested by a full scan.
- `ops/replica/replica-tuning.cnf` is updated to 384M in the repo. `SET PERSIST` keeps the value on the server
  across restarts (mysqld-auto.cnf).
- Worst-case sizing: `docs/sharding.md` §3.2 is updated. The host total is unchanged, because the replica's cap is
  still 800M.

## Lesson
- Exploratory full counts go to estimates or to an existing exact count, not to a capped replica.
- The numbers in the report use the exact counts of 19 Dec (`evidence/t07/pitr_2026-12-19.md`, D3) and no new counts.
