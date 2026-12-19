# Replication (bonus X2): a GTID replica with measured lag

## What it is, and what it is not

A second `mysqld` (the same 8.4.13 binaries) on the **same host** as production, port 3307 on 127.0.0.1, filled by
CLONE and kept in step by GTID replication (auto position, over SSL). It exists **to learn replication and to
measure lag** — and to take the platform-wide admin report off the primary.

**It is not high availability.** Both instances share the host, the disk, the memory and the network: if the
server dies, both die; a full disk stops both. In production the replica runs on another machine (ideally another
zone), with semi-synchronous replication or a managed group (InnoDB Cluster / Group Replication) if a failover with no
data loss is required, and with monitoring that runs outside both (docs/runbooks/api-down.md). The off-site copy of
the backups (T07) is what protects the data from a lost server here.

## Memory safety on a host with no swap

Production `mysqld` has a 4 GB buffer pool on a 7.6 GB host with ~2.1 GB free and no swap. The replica is sized small
(`ops/replica/replica-tuning.cnf`: buffer pool 512M, 20 connections, small per-connection buffers, lighter
performance_schema) and its systemd unit caps it: `MemoryMax=1200M` and `OOMScoreAdjust=900`, so under memory
pressure the kernel kills the replica, never production. The local rehearsal measured the replica at 352 MiB.

## Rehearsed locally before the server (evidence/x2/)

- `ops/backup/test/rehearse-pitr.sh` with `GTID=online`: dump with GTID off, GTID switched on online, the mistake
  under GTID; **drill v4** (`mysqlbinlog --skip-gtids`) recovers it; a replay without `--skip-gtids` applies
  **nothing, silently** (the GTIDs are already executed); `souqly-pitr-find.sh`, backup and binlog copy work with GTID.
- `ops/replica/test/rehearse-replica.sh`: GTID online on a source, users from `make-sql.py`, CLONE, replication over
  SSL, super_read_only, a 2,000-transaction write load (max lag 56 ms, CHECKSUM equal), applier stop/start.
  It found three things before the server did: CLONE cannot restart a server that is not `Type=notify` (ERROR 3707),
  `super_read_only` blocks the plugin install and the clone on the empty replica, and a replication password longer
  than 32 characters is refused (ERROR 3056).

## Effect of GTID on the backups (T07)

| Piece | With GTID on |
|---|---|
| nightly `mysqldump --set-gtid-purged=OFF` | unchanged: the dump restores into a scratch schema on this server, not into a replica |
| binlog copy, `.info` (file/position) | unchanged |
| restore drill | **v4 needed**: `--skip-gtids` in the replay (with `sql_log_bin=0`), else the replay is silently skipped |
| PITR | positions still work; the bad transaction can also be skipped by its GTID (`--exclude-gtids`) |

## Server steps (each run by the server admin; nothing runs before the previous step's output was checked)

| Step | What | Rollback |
|---|---|---|
| R0 | read-only checks | — |
| R1 | GTID online: `enforce_gtid_consistency` WARN → ON, `gtid_mode` OFF_PERMISSIVE → ON_PERMISSIVE → (0 anonymous) → ON, each `SET PERSIST`, the error log checked between steps; then a manual backup + binlog copy | the same steps in reverse, then `RESET PERSIST` of both |
| R2 | drill v4 installed | the previous drill from git |
| R3 | `souqly_repl` (REPLICATION SLAVE, REQUIRE SSL), `souqly_clone` (BACKUP_ADMIN), clone plugin — `x2-users.local.sql` | `DROP USER …; UNINSTALL PLUGIN clone` |
| R4 | replica instance: `/etc/mysql/replica.cnf` + `replica-tuning.cnf` (mode 644), AppArmor local lines, `mysqld --initialize-insecure`, `mysql-replica.service` (Type=notify, MemoryMax, OOMScoreAdjust) with `skip_networking` until the clone | `systemctl disable --now mysql-replica`, remove unit, cnf, AppArmor lines, `/var/lib/mysql-replica` |
| R5 | CLONE (`x2-clone.local.sql`, in tmux, watching memory) | stop the replica, delete its datadir |
| R6 | `CHANGE REPLICATION SOURCE … AUTO_POSITION=1, SOURCE_SSL=1; START REPLICA` (`x2-source.local.sql`) | `STOP REPLICA; RESET REPLICA ALL` |
| R7 | remove `skip_networking`, restart the replica; tunnel `-L 13307:127.0.0.1:3307`; second mysqld_exporter; lag alerts | — |

Watching memory during the clone (a second SSH session):

```bash
watch -n 2 'free -h; echo; systemctl status mysql-replica --no-pager | sed -n "1,5p"; echo;
  sudo mysql -S /run/mysqld-replica/mysqld.sock -e "SELECT STAGE, STATE, ROUND(ESTIMATE/1048576) AS est_mb, ROUND(DATA/1048576) AS done_mb FROM performance_schema.clone_progress" 2>/dev/null'
```

If `available` drops under ~300 MB: `sudo systemctl stop mysql-replica` (production is not touched; the clone can be
run again later).

## Lag

Measured two ways: `Seconds_Behind_Source` (coarse, NULL while the applier is stopped) and
`performance_schema.replication_applier_status_by_worker` (original commit timestamp vs. end of apply, per
transaction, in microseconds). Alerts: replica not running, lag above 30 s. The lag alert is proven with
`SOURCE_DELAY = 60` (a delayed replica, threads still running), then `SOURCE_DELAY = 0`.
