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
(`ops/replica/replica-tuning.cnf`: buffer pool 384M since 28 Dec (512M before; `evidence/x2/replica_oom_2026-12-28.md`), 20 connections, small per-connection buffers, lighter
performance_schema) and its systemd unit caps it: `MemoryMax=1200M` (800M from 28 Dec, docs/sharding.md §3.2) and `OOMScoreAdjust=900`, so under memory
pressure the kernel kills the replica, never production. The local rehearsal measured the replica at 352 MiB.

## Rehearsed locally before the server (evidence/x2/)

- `ops/backup/test/rehearse-pitr.sh` with `GTID=online`: dump with GTID off, GTID switched on online, the mistake
  under GTID; **drill v4** (`mysqlbinlog --skip-gtids`) recovers it; a replay without `--skip-gtids` applies
  **nothing, silently** (the GTIDs are already executed); `souqly-pitr-find.sh`, backup and binlog copy work with GTID.
- `ops/replica/test/rehearse-replica.sh`: GTID online on a source, users from `make-sql.py`, CLONE, replication over
  SSL, super_read_only, a 2,000-transaction write load (max lag 56 ms, CHECKSUM equal), applier stop/start.
  It found three things before the server did: CLONE cannot restart a server that is not `Type=notify` (ERROR 3707;
  on the server it still ended with 3707, see R5),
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
sudo watch -n 2 'free -h; echo; systemctl status mysql-replica --no-pager | sed -n "1,5p"; echo; df -h / | tail -1;
  mysql -S /run/mysqld-replica/mysqld.sock -e "SELECT STAGE, STATE, ROUND(ESTIMATE/1048576) AS est_mb, ROUND(DATA/1048576) AS done_mb FROM performance_schema.clone_progress" 2>/dev/null'
```

If `available` drops under ~300 MB: `sudo systemctl stop mysql-replica` (production is not touched; the clone can be
run again later).

## Lag

Measured two ways: `Seconds_Behind_Source` (coarse, NULL while the applier is stopped) and
`performance_schema.replication_applier_status_by_worker` (original commit timestamp vs. end of apply, per
transaction, in microseconds). Alerts: replica not running, lag above 30 s. The lag alert is proven with
`SOURCE_DELAY = 60` (a delayed replica, threads still running), then `SOURCE_DELAY = 0`.

## Server commands R3–R6 (prepared 19 Dec, to run 20 Dec; each step's output is checked before the next)

From the university, SSH and scp go over port 443 (`docs/server-access.md`).
`/backup` and `/var/lib/mysql-replica` are root/mysql-only: globs there go inside `sudo sh -c '…'`.

### R3 · users and the clone plugin on the SOURCE
```bash
# laptop (repo root): the file holds the two passwords (generated by ops/replica/make-sql.py, git-ignored)
scp -P 443 ops/replica/x2-users.local.sql dbadmin@<server>:/tmp/x2-users.sql
# server
sudo mysql --table < /tmp/x2-users.sql && shred -u /tmp/x2-users.sql
sudo mysql -e "SELECT plugin_name, plugin_status FROM information_schema.plugins WHERE plugin_name = 'clone';
  SELECT user, host, ssl_type, max_user_connections FROM mysql.user WHERE user IN ('souqly_repl', 'souqly_clone')"
```
Expected: two `SHOW GRANTS` (REPLICATION SLAVE; BACKUP_ADMIN), plugin `clone ACTIVE`, `ssl_type ANY` for both.
Rollback: `sudo mysql -e "DROP USER 'souqly_repl'@'localhost', 'souqly_clone'@'localhost'; UNINSTALL PLUGIN clone"`

### R4 · the replica instance (empty, networking off)
```bash
# laptop
scp -P 443 ops/replica/replica.cnf ops/replica/replica-tuning.cnf ops/replica/mysql-replica.service \
    ops/replica/apparmor-local-usr.sbin.mysqld dbadmin@<server>:/tmp/
# server: pre-checks (expected: 0 bytes, no such directory, nothing on 3307, available > 1.5Gi)
sudo wc -c /etc/apparmor.d/local/usr.sbin.mysqld; sudo ls -d /var/lib/mysql-replica; sudo ss -ltnp | grep ':3307 '; free -h
sudo cp -p /etc/apparmor.d/local/usr.sbin.mysqld /root/apparmor-local-usr.sbin.mysqld.before-x2
sudo install -m 644 -o root -g root /tmp/replica.cnf /tmp/replica-tuning.cnf /etc/mysql/
sudo install -m 644 -o root -g root /tmp/mysql-replica.service /etc/systemd/system/
sudo sh -c 'cat /tmp/apparmor-local-usr.sbin.mysqld >> /etc/apparmor.d/local/usr.sbin.mysqld' && sudo apparmor_parser -r /etc/apparmor.d/usr.sbin.mysqld
sudo install -d -o mysql -g mysql -m 750 /var/lib/mysql-replica
# read_only off for the initialize only (it writes the system tables; the cnf says super_read_only=ON)
sudo -u mysql /usr/sbin/mysqld --defaults-file=/etc/mysql/replica.cnf --initialize-insecure --read-only=OFF --super-read-only=OFF
sudo tail -5 /var/log/mysql/replica-error.log
sudo systemctl daemon-reload && sudo systemctl start mysql-replica
systemctl status mysql-replica --no-pager | sed -n '1,6p'
sudo systemctl show mysql-replica -p MemoryMax -p OOMScoreAdjust -p Type
sudo mysql -S /run/mysqld-replica/mysqld.sock -e "SELECT @@port, @@server_id, @@gtid_mode, @@super_read_only, @@innodb_buffer_pool_size/1048576 AS bp_mb, @@max_connections, @@skip_networking, @@log_bin, @@datadir"
free -h
sudo journalctl -k --since '-15 min' --no-pager | grep -i 'apparmor="DENIED"' || echo 'no AppArmor denials'
sudo grep -iE '\[(Warning|ERROR)\]' /var/log/mysql/replica-error.log
rm -f /tmp/replica.cnf /tmp/replica-tuning.cnf /tmp/mysql-replica.service /tmp/apparmor-local-usr.sbin.mysqld
```
Expected: active (running); MemoryMax=1258291200, OOMScoreAdjust=900, Type=notify; `@@port` 0 (skip_networking), server_id 2,
gtid_mode ON, super_read_only 1, bp_mb 512, max_connections 20, skip_networking 1, log_bin 0,
datadir /var/lib/mysql-replica/. Production untouched. `sudo tail /var/log/mysql/replica-error.log` if it fails.
Rollback:
```bash
sudo systemctl disable --now mysql-replica
sudo rm -f /etc/systemd/system/mysql-replica.service /etc/mysql/replica.cnf /etc/mysql/replica-tuning.cnf && sudo systemctl daemon-reload
sudo cp -p /root/apparmor-local-usr.sbin.mysqld.before-x2 /etc/apparmor.d/local/usr.sbin.mysqld && sudo apparmor_parser -r /etc/apparmor.d/usr.sbin.mysqld   # it was empty before
sudo rm -rf /var/lib/mysql-replica /var/log/mysql/replica-error.log
```

### R5 · CLONE (heavy disk I/O; took 53 s for 20.4 GB on 20 Dec; not 00:15–01:00 UTC)
```bash
# laptop
scp -P 443 ops/replica/x2-clone.local.sql dbadmin@<server>:/tmp/x2-clone.sql
# server, SSH session 2: memory and progress
sudo watch -n 2 'free -h; echo; systemctl status mysql-replica --no-pager | sed -n "1,5p"; echo; df -h / | tail -1;
  mysql -S /run/mysqld-replica/mysqld.sock -e "SELECT STAGE, STATE, ROUND(ESTIMATE/1048576) AS est_mb, ROUND(DATA/1048576) AS done_mb FROM performance_schema.clone_progress" 2>/dev/null'
# server, SSH session 1, inside tmux
tmux new -s clone
sudo mysql -S /run/mysqld-replica/mysqld.sock < /tmp/x2-clone.sql; shred -u /tmp/x2-clone.sql
```
On the server (20 Dec) the session ended with **ERROR 3707** "Restart server failed (mysqld is not managed by
supervisor process)" and MY-013462 in replica-error.log: the clone itself is complete; the replica has shut down and
must be started by hand: `sudo systemctl start mysql-replica` (then the checks below; all stages `Completed`).
mysqld trusts the `MYSQLD_PARENT_PID` environment variable, not `Type=notify`, to know it is supervised. If the
session instead ends with a lost connection, the replica restarted by itself (exit 16). If `available` in `free -h`
drops under ~300 MB: `sudo systemctl stop mysql-replica` (production is not touched; the clone can run again).
```bash
sudo mysql -S /run/mysqld-replica/mysqld.sock -e "SELECT STATE, ERROR_NO, BEGIN_TIME, END_TIME, BINLOG_FILE, BINLOG_POSITION FROM performance_schema.clone_status\G
  SELECT @@gtid_executed, @@super_read_only, @@server_id"
sudo du -sh /var/lib/mysql-replica
```
Expected: STATE Completed, ERROR_NO 0; gtid_executed `48b0c255-…:1-N`; super_read_only 1; server_id 2; ~19 GB.
Rollback: `sudo systemctl stop mysql-replica && sudo sh -c 'rm -rf /var/lib/mysql-replica/*'` (then R4's initialize
again before another clone).

### R6 · replication on (auto position, SSL)
```bash
# laptop
scp -P 443 ops/replica/x2-source.local.sql dbadmin@<server>:/tmp/x2-source.sql
# server
sudo mysql -S /run/mysqld-replica/mysqld.sock < /tmp/x2-source.sql && shred -u /tmp/x2-source.sql
sleep 5
sudo mysql -S /run/mysqld-replica/mysqld.sock -e "SHOW REPLICA STATUS\G" | grep -E "Replica_(IO|SQL)_Running:|Source_SSL_Allowed|Auto_Position|Seconds_Behind_Source|Last_(IO|SQL)_Error:|Retrieved_Gtid_Set|Executed_Gtid_Set"
sudo mysql -e "SELECT sbt.VARIABLE_VALUE AS ssl_cipher FROM performance_schema.status_by_thread sbt JOIN performance_schema.threads t USING (THREAD_ID) WHERE t.PROCESSLIST_USER = 'souqly_repl' AND sbt.VARIABLE_NAME = 'Ssl_cipher'"
```
Expected: IO Yes, SQL Yes, Source_SSL_Allowed Yes, Auto_Position 1, Seconds_Behind_Source 0, no errors, a TLS cipher
on the source side, Executed_Gtid_Set = the source's gtid_executed.
Rollback: `sudo mysql -S /run/mysqld-replica/mysqld.sock -e "STOP REPLICA; RESET REPLICA ALL"`

### R7.1 · replica on the network (loopback only) and its relay log renamed
`replica.cnf` drops `skip_networking` (after the CLONE the accounts are the source's, none without a password) and
names the relay log `replica-relay-bin` (MY-010604). `RESET REPLICA` first empties the old relay logs; it keeps the
connection settings (source, user, auto position, SSL), and GTID auto position resumes exactly where the replica is.
```bash
# laptop
scp -P 443 ops/replica/replica.cnf dbadmin@<server>:/tmp/
# server
sudo mysql -S /run/mysqld-replica/mysqld.sock -e "STOP REPLICA; RESET REPLICA"
sudo install -m 644 -o root -g root /tmp/replica.cnf /etc/mysql/ && rm -f /tmp/replica.cnf
sudo systemctl restart mysql-replica && sleep 5
sudo ss -ltnp | grep -E ':(3306|3307) '                # both on 127.0.0.1 only
sudo mysql -S /run/mysqld-replica/mysqld.sock -e "SELECT @@port, @@skip_networking, @@relay_log_basename; SHOW REPLICA STATUS\G" | grep -E "@@|^[0-9]|Running:|Seconds_Behind|Last_(IO|SQL)_Error:|Relay_Log_File|Executed_Gtid_Set"
sudo sh -c 'ls -la /var/lib/mysql-replica/*relay-bin*'
sudo grep -iE '\[(Warning|ERROR)\]' /var/log/mysql/replica-error.log | tail -5
```
Expected: 3307 on 127.0.0.1; port 3307, skip_networking 0, relay_log_basename `/var/lib/mysql-replica/replica-relay-bin`;
IO/SQL Yes, lag 0, no errors, `Relay_Log_File replica-relay-bin.00000N`; old `db102-souqly-relay-bin.*` files may
remain from before the rename: remove them once the replica runs (`sudo sh -c 'rm /var/lib/mysql-replica/db102-souqly-relay-bin.*'`).
Rollback: the previous `replica.cnf` from git (`skip_networking = ON`, no relay_log line), restart.

### R7.2 · tunnel with the replica (WSL)
`ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100 -L 13307:127.0.0.1:3307 dbadmin@<server>`

### R7.3 · laptop: exporter, lag measurement, read/write split
- `docker compose up -d mysqld-exporter-replica` (ops/monitoring; `mysqld-exporter-replica.local.cnf` = the
  monitoring cnf with port 13307, git-ignored), reload Prometheus: job `mysqld-replica`, alerts ReplicaDown,
  ReplicaNotRunning, ReplicaLagHigh (`ops/monitoring/prometheus/alerts.yml`, runbook `docs/runbooks/replica.md`),
  Grafana row "Replica".
- `npx tsx ../db/x2/lag.mts` (from backend/): 40 sequential checkouts and 3 bursts on store 201, lag of each GTID
  from the replica's own timestamps → `evidence/x2/lag_<stamp>.md`.
- API with `DB_REPLICA_PORT=13307`: `GET /api/admin/reports/daily` answers with
  `readFrom: { target: replica | primary, reason, waitMs }` (backend/src/db/replica.ts).
- Lag guard: the primary's `gtid_executed`, then `WAIT_FOR_EXECUTED_GTID_SET(gtid, REPLICA_LAG_GUARD_S)` on the
  replica; caught up → the replica answers (nothing stale: it has every transaction the primary had when the request
  started), else the primary. No extra privilege for souqly_app. **Guard 1 s** (decision 24 Dec): the admin report's
  target is under 2 s, and a lagging replica costs the full wait before the primary answers; 5 s would break the
  target by itself. Measured apply lag is milliseconds, so 1 s never rejects a healthy replica.
- After `STOP REPLICA; RESET REPLICA` and a restart the threads stay stopped: `START REPLICA` by hand (R7.1).

### R7.4 · alert proofs (with `lag.mts --load` writing on store 201)
1. ReplicaNotRunning: `sudo mysql -S /run/mysqld-replica/mysqld.sock -e "STOP REPLICA SQL_THREAD"`, ~3 min, then
   `START REPLICA SQL_THREAD`. While stopped, the report answers from the primary (`reason lag_guard`).
2. ReplicaLagHigh: `STOP REPLICA SQL_THREAD; CHANGE REPLICATION SOURCE TO SOURCE_DELAY = 60; START REPLICA SQL_THREAD`,
   ~4 min of load, then `STOP REPLICA SQL_THREAD; CHANGE REPLICATION SOURCE TO SOURCE_DELAY = 0; START REPLICA SQL_THREAD`.
