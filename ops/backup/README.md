# Backup & recovery (T07)

Adapted from the DB102 kit (`kit-reference/`, unchanged copy) to the project schema `shopdb_full`.

| File                      | Installed as                | Runs                              |
| ------------------------- | --------------------------- | --------------------------------- |
| `setup-server.sh`         | —                           | once, `sudo bash setup-server.sh` |
| `souqly-backup-lib.sh`    | `/usr/local/lib/`           | sourced by the others             |
| `souqly-backup.sh`        | `/usr/local/bin/`           | nightly 00:30 UTC                 |
| `souqly-binlog-copy.sh`   | `/usr/local/bin/`           | every 15 min                      |
| `souqly-restore-drill.sh` | `/usr/local/bin/`           | on demand (drill / PITR)          |
| `souqly-t07-evidence.sh`  | `/usr/local/bin/`           | on demand                         |
| `souqly-backup.cron`      | `/etc/cron.d/souqly-backup` | —                                 |

## Design (and why)

- **Full logical dump nightly**: `mysqldump --single-transaction --source-data=2 --routines --events --triggers`.
  `--single-transaction` reads one InnoDB snapshot, so the app keeps writing. `--source-data=2` records the
  binlog file/position of that snapshot (as a comment), which is the start point for point-in-time recovery.
  Cost: a global read lock for the moment it takes to read that position (milliseconds when no long
  statement is running), so the job runs at the quietest hour.
- **Verified**: `gzip -t`, the `-- Dump completed` trailer, a `.sha256` file and a `.info` file
  (binlog file/position, size, duration). The dump goes to `*.part` first, so a half-written file is never
  taken for a backup.
- **Binlogs every 15 min**: `FLUSH BINARY LOGS`, then copy every closed binlog from the oldest kept dump's
  position on into `/backup/binlog`. Losing the data directory loses at most the open binlog, so
  **RPO ≤ 15 min**. Older binlogs cannot be replayed onto any kept dump, so they are neither copied nor kept.
- **Excluded table** (`IGNORE_TABLES`, default `events_old`): the pre-partitioning copy of `events` kept until after
  submission (T06, decision D4). Its rows also live in the partitioned `events`, so dumping it would add 4+ GB per night.
  The list goes into `.info` (`ignored_tables=`). A name that does not exist is ignored, so the default can stay.
- **Retention**: 7 days of dumps; binlog copies follow the oldest dump.
- **Least privilege**: user `souqly_backup` (the kit's grants plus `SHOW_ROUTINE`), password generated on the
  server into `/etc/mysql/souqly-backup.cnf` (0600, root). The app user and the DBA user are not used.
- **Safety**: `flock` (no overlapping runs), a free-disk check before each dump and drill, one log line per run
  in `/var/log/souqly-backup.log`.
- **Drill / PITR**: restore into a scratch schema (`shopdb_full_drill`, or `shopdb_pitr` with `--target`) with
  `sql_log_bin=0`, then optionally replay the copied binlogs with `mysqlbinlog --rewrite-db` from the dump's position
  `--until` a time, or to `--stop FILE:POS` and again from `--resume FILE:POS` (skips one bad transaction).
  Verify: row counts per table against production (rows with PK ≤ the copy's max PK) and `CHECKSUM TABLE` on
  `tenants`/`stores`. Times restore and replay (RTO). `shopdb_full` is only read. See `docs/backup-recovery.md`.

Limits: the copies live on the same server (a lost server loses them), and an off-site copy (`rsync`/`scp` of
`/backup` to another host) is the next step. GTID is off; if it is turned on, PITR replay needs `--skip-gtids`.

## Rollback

`sudo bash setup-server.sh --uninstall` removes the cron, the scripts, the .cnf and the MySQL user; `/backup` is kept.
