# Runbook: replica alerts (X2)

The replica is a second mysqld on the same host (port 3307, `mysql-replica.service`), fed by GTID replication over
SSL from the production server. It serves the admin GMV report only (read/write split with a lag guard) and the lag
measurement. It is **not** high availability (docs/replication.md). If it is down, the admin report reads the primary
and nothing else changes: these alerts never page anyone at night.

**Alerts**
- *ReplicaDown*: the replica's exporter cannot reach it: the service is stopped, or the tunnel lacks
  `-L 13307:127.0.0.1:3307`, or the exporter container is down.
- *ReplicaNotRunning*: the replica runs but its IO thread (receives the binlog) or SQL thread (applies it) stopped.
- *ReplicaLagHigh*: `Seconds_Behind_Source` above 30 s for 1 minute.

**Look first** (on the server)
```bash
systemctl status mysql-replica --no-pager | sed -n '1,5p'
sudo mysql -S /run/mysqld-replica/mysqld.sock -e "SHOW REPLICA STATUS\G" | grep -E "Running:|Seconds_Behind|Last_(IO|SQL)_Errno|Last_(IO|SQL)_Error:|SQL_Delay|Retrieved_Gtid_Set|Executed_Gtid_Set"
sudo mysql -S /run/mysqld-replica/mysqld.sock -e "SELECT WORKER_ID, LAST_ERROR_NUMBER, LEFT(LAST_ERROR_MESSAGE,120) FROM performance_schema.replication_applier_status_by_worker"
sudo tail -20 /var/log/mysql/replica-error.log
free -h
```

**Fix**
- Service stopped (OOM kill, crash, a CLONE that ended with ERROR 3707): `sudo systemctl start mysql-replica`.
  It resumes from its GTID position by itself (auto position, `relay_log_recovery`).
- **After any restart of the replica, check the threads** (`SHOW REPLICA STATUS`: IO/SQL Yes). They start by
  themselves because `skip_replica_start` is OFF (the default; kept on purpose so an OOM kill or a reboot heals
  without a person). They do **not** after `STOP REPLICA; RESET REPLICA` followed by a restart (R7.1, 24 Dec): then
  run `START REPLICA` by hand. ReplicaNotRunning catches a forgotten start within a minute.
- Threads stopped by hand (`STOP REPLICA`): `START REPLICA`.
- `Last_IO_Error` 2061/1045 (SSL or password): the `souqly_repl` account on the source; `SHOW GRANTS` there.
- `Last_SQL_Error` (a transaction failed on the replica): never skip it blindly. The replica is a copy; re-clone it
  (docs/replication.md R4/R5) rather than patch rows.
- Lag: `SQL_Delay` not 0 means a delayed replica was left on: `STOP REPLICA SQL_THREAD;
  CHANGE REPLICATION SOURCE TO SOURCE_DELAY = 0; START REPLICA SQL_THREAD`. Otherwise a heavy write burst on the
  source (bulk job, migration): lag falls once it ends; the split already sends the report to the primary.
- Tunnel: restart it with `-L 13307:127.0.0.1:3307` (docs/server-access.md).

**Proved** (24 Dec, evidence/x2/replica_server_2026-12-20.md R7.4): ReplicaNotRunning with `STOP REPLICA SQL_THREAD`
(firing 22:16:29, resolved 22:17:44), ReplicaLagHigh with `SOURCE_DELAY = 60` under checkout load on store 201 (lag
up to 67 s; firing 22:23:44, resolved 22:26:44), ReplicaDown while the exporter container was missing (21:42–21:56).
Meanwhile the admin report fell back to the primary within one request (`reason lag_guard`, 1.5–1.8 s).
