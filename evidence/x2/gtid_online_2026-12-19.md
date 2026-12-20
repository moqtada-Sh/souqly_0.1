# X2 · GTID switched on online in production (19 Dec 2026, db102-souqly, MySQL 8.4.13)

Official order, each step `SET PERSIST` run by the server admin; after every step the error log (table
`performance_schema.error_log` since the step's T0, and `grep -iE "gtid|enforce" /var/log/mysql/error.log`) was
read and the next step started only when it was clean. No restart.

| Step | T0 (UTC) | Result | Log since T0 |
|---|---|---|---|
| R0 checks | 19 Dec | gtid_mode OFF, enforce OFF, server_id 1, uuid 48b0c255-e6b7-11f1-94ec-92000a90608f, mysqld-auto.cnf empty, 0 anonymous | only older MY-014084 / MY-015116 from the PITR restore (14:52–14:54) |
| R1.1 `enforce_gtid_consistency = WARN` | 21:39:55 | WARN; then 10 min of representative writes (21:41:41–21:51:58, 11 rounds: t05:race, t05:deadlock, checkout + restoreDemo, incremental ES sync, search via the API; ~500 checkouts on store 201, every run restored gap-free, 0 failures) | **empty** (no ER_GTID_UNSAFE_*) |
| R1.2 `enforce_gtid_consistency = ON` | 22:00:49 | ON | empty |
| R1.3 `gtid_mode = OFF_PERMISSIVE` | 22:01:51 | OFF_PERMISSIVE | `System MY-010035 Changed GTID_MODE from OFF to OFF_PERMISSIVE.` |
| R1.4 `gtid_mode = ON_PERMISSIVE` | 22:02:59 | ON_PERMISSIVE | `System MY-010035 … OFF_PERMISSIVE to ON_PERMISSIVE.` |
| R1.5 wait for anonymous transactions | 22:03:59 | Ongoing_anonymous_transaction_count = 0 at the first check | — |
| R1.6 `gtid_mode = ON` | 22:04:46 | ON; mysqld-auto.cnf holds gtid_mode ON and enforce_gtid_consistency ON (survive a restart) | `System MY-010035 … ON_PERMISSIVE to ON.` |

First transactions with GTIDs: a test checkout on demo store 201 at 22:05:41 (S201-00000002, then restoreDemo +
assertGapFree, S201-00000001 kept): `gtid_executed = 48b0c255-e6b7-11f1-94ec-92000a90608f:1-8`, binlog.000335.

Rollback (not needed): the steps in reverse (ON → ON_PERMISSIVE → OFF_PERMISSIVE → OFF, enforce → OFF), then
`RESET PERSIST` of both. Rehearsed first on a container: evidence/x2/pitr_rehearsal_gtid_online_2026-12-19.txt.

## R1.7 · backup and binlog copy with GTID on (run by hand, 22:15 UTC)

```
2026-12-19 22:19:47 UTC [dump] OK /backup/dumps/shopdb_full-2026-12-19-2215.sql.gz 1.8G in 238s binlog=binlog.000336:198
2026-12-19 22:19:52 UTC [binlog] OK copied=1 pruned=0 kept_from=binlog.000110 open=binlog.000338 total=3.2G
```
- `.info`: file=shopdb_full-2026-12-19-2215.sql.gz, seconds=238, bytes=1913556395, binlog_file=binlog.000336,
  binlog_pos=198, ignored_tables=events_old (same size and time as before GTID: 239 s / 241 s).
- The copied binlog.000335 (the test checkout) holds `GTID_NEXT='48b0c255-e6b7-11f1-94ec-92000a90608f:1'`, `:2`,
  `:3` (GTID events, no longer ANONYMOUS); binlog.000337 is empty (only `GTID_NEXT='AUTOMATIC'`).
- Lesson for the runbooks: `/backup` is root-only, so a glob in `$(ls /backup/dumps/*.info)` expanded by the admin's
  shell before `sudo` matches nothing; the commands were re-run as `sudo sh -c '…'` (docs/backup-recovery.md).

## R2 · restore drill v4 installed

`sha256 0eb034f5bcffe133958c044f58bf5f0540347a32f45cbc7d37736348d0280192` = git; line 134
`FILTER=(--rewrite-db="$DB->$TARGET" --database="$TARGET" --skip-gtids)` (without `--skip-gtids` a replay on a GTID
server applies nothing, silently: evidence/x2/pitr_rehearsal_gtid_online_2026-12-19.txt).

## First nightly backup with GTID ON (20 Dec 2026, cron 00:30 UTC)

From Prometheus (node_exporter textfile collector on the server, read through the tunnel at 07:13 UTC):

| Metric | Value |
|---|---|
| `souqly_backup_last_dump_timestamp_seconds` | 1797726838 = 2026-12-20 00:33:58 UTC |
| `souqly_backup_last_dump_duration_seconds` | 237 (R1.7 manual dump, GTID already ON: 238; before GTID: ~240) |
| `souqly_backup_last_dump_bytes` | 1,913,556,409 (1.8 GiB, same as R1.7) |
| `souqly_backup_last_binlog_copy_timestamp_seconds` | 2026-12-20 07:00:01 UTC (the copy runs every 15 min) |
| `souqly_backup_dumps` | 5 |
| alerts | only Watchdog (heartbeat) and SouqlyApiDown (the laptop API was not running; unrelated) |

The dump keeps `--set-gtid-purged=OFF`, so it has no `SET @@GLOBAL.GTID_PURGED` and still restores into a scratch
schema on this server (the drill v4 path).

Server side (`/var/log/souqly-backup.log` and the newest `.info`, read by Moqtada at ~07:20 UTC):
- binlog copy OK every 15 minutes all night; last 07:15:06 UTC, `open=binlog.000376`, total 3.2G. Each copy runs
  `FLUSH BINARY LOGS`, so the server makes 4 small binlogs an hour (348 → 376 overnight); that is the file count, not
  extra data.
- `.info`: `file=shopdb_full-2026-12-20-0030.sql.gz`, `seconds=237`, `bytes=1913556409`, `binlog_file=binlog.000348`,
  `binlog_pos=198`, `ignored_tables=events_old`.
- `zcat … | head -n 60 | grep -c GTID_PURGED` = 0.

Verdict: the nightly backup and the binlog copy work unchanged with GTID ON.

## R3 · replication users and the clone plugin on the source (20 Dec 2026, morning)

`sudo mysql --table < /tmp/x2-users.sql && shred -u /tmp/x2-users.sql` (file from `ops/replica/make-sql.py`,
passwords never displayed):

| Check | Result |
|---|---|
| `SHOW GRANTS` souqly_repl | `REPLICATION SLAVE ON *.*` |
| `SHOW GRANTS` souqly_clone | `USAGE` + `BACKUP_ADMIN ON *.*` |
| `information_schema.plugins` | `clone ACTIVE` |
| `mysql.user` | both `@localhost`, `ssl_type ANY` (REQUIRE SSL), `max_user_connections 2` |
| `performance_schema.error_log`, last 5 min | empty |
| `/tmp/x2-users.sql` | gone (shred) |

## R4 · the replica instance, empty, networking off (20 Dec 2026, 07:22–07:23 UTC)

Pre-checks: AppArmor local file 0 bytes (copied to `/root/apparmor-local-usr.sbin.mysqld.before-x2`), no
`/var/lib/mysql-replica`, nothing on 3307, `available` 2.1Gi.

| Check | Result |
|---|---|
| `apparmor_parser -r` | no errors |
| `--initialize-insecure` | 8.4.13-0ubuntu0.26.04.1, InnoDB init started/ended, MY-010453 (root empty password, expected), "Initialization - end" 07:22:48 |
| `systemctl status` | active (running) since 07:23:18, "Server is operational" |
| unit | Type=notify, MemoryMax=1258291200, OOMScoreAdjust=900 |
| variables | `@@port` 0 (skip_networking reports 0), server_id 2, gtid_mode ON, super_read_only 1, bp 512 MB, max_connections 20, log_bin 0, datadir /var/lib/mysql-replica/ |
| memory | `available` 2.1Gi → 1.7Gi |
| AppArmor | no denial for mysqld (the only DENIED lines are profile="who", the login motd, 07:08–07:21) |
| replica-error.log | MY-010453 and MY-010068 (auto-generated CA is self-signed) warnings only, no ERROR |
| production | `mysql` active, 3306 on 127.0.0.1 only |

Incident during R5 preparation: a masking script displayed the `souqly_clone` password (an apostrophe in a comment
shifted the quote pairing). The user is `@localhost`, REQUIRE SSL, BACKUP_ADMIN only; its password was replaced
before the clone (`ops/replica/x2-rotate-clone.local.sql`, ALTER USER), and masking now hides every 32-character
token without parsing quotes, then asserts none is left.
