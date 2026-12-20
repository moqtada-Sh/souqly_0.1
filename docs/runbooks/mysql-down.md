# MySQLDown / MySQLExporterDown / MySQLConnectionsHigh

**Meaning.**
- *MySQLDown*: mysqld_exporter runs but cannot connect to MySQL for 1 minute: the server, mysqld, or the SSH tunnel
  (`127.0.0.1:13306`) is down. The API fails at the same time (`/health/db` = 503).
- *MySQLExporterDown*: the exporter container itself is not running (we are blind, the database may be fine).
- *MySQLConnectionsHigh*: more than 80 % of `max_connections` (151) in use for 5 minutes.

**Look first**
1. Is the tunnel up? `Test-NetConnection 127.0.0.1 -Port 13306` (Windows) / `nc -z 127.0.0.1 13306`. If not, start
   it again: `ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100 dbadmin@<server>`.
2. On the server: `sudo systemctl status mysql`, `sudo tail -50 /var/log/mysql/error.log`, `df -h /`.
3. Exporter: `docker compose -f ops/monitoring/docker-compose.yml ps` and `logs mysqld-exporter`.
4. Connections: `SELECT user, COUNT(*) FROM information_schema.processlist GROUP BY user` as `souqly_dba`.

**Usual causes.** The laptop slept or the SSH session dropped (most common in this setup); mysqld stopped
(out of disk, OOM); the exporter's user `souqly_monitor` missing or its password changed; a connection leak or too
large `DB_POOL_SIZE` / `DB_BATCH_POOL_SIZE`.

**Fix.** Restart the tunnel; restart mysqld only with `sudo systemctl restart mysql` after reading the error log;
disk full → [disk-and-backup.md](disk-and-backup.md). Connection leak → restart the API and find the unreleased
connection (`db_pool_connections{state="free"}` stays at 0).

**Over when** MySQL = UP on the dashboard and the alert resolves.
