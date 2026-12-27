# Binlog retention: PURGE to the oldest dump + binlog_expire 8 days (27 Dec 2026, 23:31 UTC)

Decided 19 Dec (finding: binlogs older than every dump use disk and serve no restore), run after X2.

**Before** (read-only, 23:27 UTC): `binlog_expire_logs_seconds` 2592000 (30 days, compiled default) with
`binlog_expire_logs_auto_purge` ON; 1045 binlogs `binlog.000083` → `binlog.001127`, 3.15 GiB, almost all of it in
the 252 files before `binlog.000335` (GTID went on in binlog.000335, 19 Dec). The default 30-day expire had already
removed the oldest files seen on 19 Dec (7.6 GiB before binlog.000110). Source `gtid_executed` `48b0c255-…:1-220`,
`gtid_purged` empty; replica IO/SQL Yes, lag 0, `Executed_Gtid_Set` `:1-220`.

**Why it is safe**
- PITR reads only the copies in `/backup/binlog` (`souqly-pitr-find.sh`, drill v4), which the binlog copy keeps from
  the oldest dump's `binlog_file` on. The purge target was that same file, read from the oldest dump's `.info` at
  run time, so even the server keeps every binlog a restore from any kept dump can need.
- Replica: everything the source purges must already be applied there. Checked before:
  `GTID_SUBSET(source gtid_executed, replica gtid_executed) = 1`; after: `GTID_SUBSET(gtid_purged, replica) = 1`.
- 8 days > the dump retention (`KEEP_DAYS=7`, `find -mtime +7` deletes at ≥ 8 days); in normal operation the copy
  (every 15 min) and the replica (milliseconds) need minutes of binlogs.

**Run** (Moqtada, server): `PURGE BINARY LOGS TO '<oldest dump binlog_file>'; SET PERSIST
binlog_expire_logs_seconds = 691200` — done 23:31:10 UTC.

| After | Result |
|---|---|
| first binlog | `binlog.000336` (the oldest dump kept: the R1.7 dump of 19 Dec 22:15, `binlog.000336:198`) |
| binlogs | 793 files |
| `gtid_purged` | `48b0c255-…:1-8` (the GTIDs of binlog.000335: the first checkout after GTID went on) |
| `GTID_SUBSET(gtid_purged, replica executed)` | 1 |
| replica | IO/SQL Yes, lag 0 |
| `binlog_expire_logs_seconds` | 691200, persisted in `mysqld-auto.cnf` |
| disk | 71G → 68G available |

Rollback: none needed for the purge (the files were older than every dump, and their transactions are on the
replica). Expire: `SET PERSIST binlog_expire_logs_seconds = 2592000`.
