# Monitoring (T09)

Prometheus + Alertmanager + Grafana + mysqld_exporter run on the laptop in Docker (about 150 MB RAM, every port on
127.0.0.1). The course server runs only `prometheus-node-exporter` (apt, 127.0.0.1:9100) and one read-only MySQL user,
`souqly_monitor`. Both are reached through the SSH tunnel that the app already uses:

```bash
ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100 -L 13307:127.0.0.1:3307 dbadmin@<server>
# 13307: the X2 replica (mysqld-exporter-replica, the admin report's read/write split)
```

| Piece | Where | Reads | Port |
|---|---|---|---|
| API `/metrics` (prom-client) | laptop | latency per route, status codes, pool, transactions, retries, timeouts, tenant violations, login failures | 4000 |
| mysqld_exporter v0.17.2 | laptop (Docker) | `SHOW GLOBAL STATUS/VARIABLES`, `information_schema.innodb_metrics`, processlist, as `souqly_monitor` (PROCESS, REPLICATION CLIENT, SELECT on performance_schema, 3 connections max) | 127.0.0.1:9104 |
| node_exporter | server (apt) | CPU, memory, disks, + `souqly_backup.prom` (textfile collector) | server 127.0.0.1:9100 → laptop 19100 |
| Prometheus v3.5.0 | laptop (Docker) | scrapes every 15 s, 15 days retention, alert rules `prometheus/alerts.yml` | 127.0.0.1:9090 |
| Alertmanager v0.28.1 | laptop (Docker) | sends every alert (firing and resolved) to alert-log | 127.0.0.1:9093 |
| alert-log | laptop (Docker) | webhook receiver: `data/alert-log/alerts.jsonl` | internal |
| Grafana 12.1.1 | laptop (Docker) | dashboard **Souqly Health**, anonymous viewer | 127.0.0.1:3000 |

## Run

```bash
cd ops/monitoring
cp .env.example .env                 # once: set GRAFANA_ADMIN_PASSWORD (git-ignored)
# mysqld-exporter.local.cnf (git-ignored) holds souqly_monitor's password; it is generated together with
# monitor-user.local.sql, the CREATE USER file that is run once on the server (sudo mysql < file).
docker compose up -d
open http://127.0.0.1:3000/d/souqly-health      # dashboard
open http://127.0.0.1:9090/alerts               # alert rules and their state
docker compose logs -f alert-log                # one line per alert notification
```

The dashboard is generated: edit `grafana/build_dashboard.py`, run `python grafana/build_dashboard.py`, then
`docker compose restart grafana`. Check the rules after an edit:
`docker compose exec prometheus promtool check rules /etc/prometheus/alerts.yml`, then
`curl -X POST http://127.0.0.1:9090/-/reload`.

## Alerts

| Alert | Fires when | Runbook |
|---|---|---|
| SouqlyApiDown | `/metrics` unreachable 1 min | docs/runbooks/api-down.md |
| SouqlyApiLatencyP95High | API p95 > 1 s for 5 min | docs/runbooks/api-latency.md |
| SouqlyApi5xxRatioHigh | 5xx > 1 % for 5 min | docs/runbooks/api-5xx.md |
| SouqlyTxRetriesExhausted | a transaction gave up after its retries | docs/runbooks/deadlocks.md |
| SouqlyTenantViolationAttempt | a cross-tenant id was refused | docs/runbooks/tenant-violation.md |
| MySQLDown | exporter up, MySQL (or the tunnel) unreachable 1 min | docs/runbooks/mysql-down.md |
| MySQLExporterDown | exporter container down 1 min | docs/runbooks/mysql-down.md |
| MySQLDeadlocks | InnoDB `lock_deadlocks` grew in the last minute | docs/runbooks/deadlocks.md |
| MySQLConnectionsHigh | > 80 % of max_connections for 5 min | docs/runbooks/mysql-down.md |
| ServerDiskFreeLow | / under 20 % free for 5 min | docs/runbooks/disk-and-backup.md |
| BackupTooOld | newest verified dump older than 26 h | docs/runbooks/disk-and-backup.md |
| BackupMetricsMissing | backup metrics missing or older than 1 h | docs/runbooks/disk-and-backup.md |
| NodeExporterDown | 127.0.0.1:19100 unreachable 2 min | docs/runbooks/disk-and-backup.md |

## Server side (run once, by the server admin)

`ops/monitoring/node-exporter/souqly.conf` is the systemd drop-in that keeps node_exporter on loopback; it is
installed before the package so the exporter never listens on a public address. `souqly-backup-metrics.sh` (in
`ops/backup/`) writes the backup metrics after every dump and every binlog copy. The exact commands and their
rollback are in `docs/backup-recovery.md` → *Monitoring hooks*.

## Stop / remove

`docker compose down` stops everything (data stays in the `prometheus-data` / `grafana-data` volumes);
`docker compose down -v` also deletes them. On the server: see the rollback in `docs/backup-recovery.md`.
