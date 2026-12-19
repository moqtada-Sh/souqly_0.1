# T09 / T07 server setup, 19 Dec 2026 (run by the server admin with sudo; results as reported)

## A. read-only checks before anything changed
- deployed scripts = git (sha256): drill 34aa738b…, lib 6ba0478e…, binlog-copy 99cacff8…, backup 44a28388…
- /backup, /backup/dumps, /backup/binlog: root:root 0700
- binlogs every 15 min (binlog.000296–000298, 202 bytes each); log `[binlog] OK copied=1 pruned=0 kept_from=binlog.000110 open=binlog.000299 total=3.2G`
- cron: `30 0 * * *` souqly-backup.sh, `*/15` souqly-binlog-copy.sh
- server: 4 vCPU, 7.6 GiB RAM (2.1 GiB available, no swap); / 149.87 GB, 29.1 % used (~106 GB free); tmux present
- prometheus-node-exporter: not installed, candidate 1.10.2-1

## B. monitoring user
- `souqly_monitor@localhost` created (MAX_USER_CONNECTIONS 3): GRANT PROCESS, REPLICATION CLIENT ON *.*;
  GRANT SELECT ON performance_schema.*. The SQL file (password inside) was removed with shred.

## Installed
- scripts, sha256 equal to git: drill 1826496657b8…, pitr-find 75030cf7d0dc…, backup-metrics 992481b3785d…,
  backup 7ea1507987d6…, binlog-copy 8a413add11fe…, offsite-export d51321f318b9…
- node_exporter 1.10.2 with the systemd drop-in installed first: `LISTEN 127.0.0.1:9100` only
- textfile metrics: `souqly_backup_dumps 3`, `souqly_backup_last_dump_bytes 1.913505907e+09`,
  `souqly_backup_last_dump_duration_seconds 239`, + last_dump / last_binlog_copy / metrics timestamps
- MySQL not restarted by apt (ActiveEnterTimestamp Sun 2026-12-13 06:56:52 UTC); the OS asks for a reboot after
  updates: postponed until after submission
- sudoers `/etc/sudoers.d/souqly-offsite` parsed OK; `sudo -n souqly-offsite-export.sh manifest` runs without a password
- tunnel now: `-L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100`

## Laptop side
- Prometheus targets: souqly-api, mysqld, node, prometheus all `up`; `mysql_up 1`, deadlock counter 624,
  disk free on / 66.8 %, last backup age 13.9 h
- dashboard: `dashboard_2026-12-19.png`
- alert history (ops/monitoring/data/alert-log/alerts.jsonl): MySQLExporterDown firing 13:56:28Z → resolved 14:26:29Z;
  NodeExporterDown firing 13:57:08Z → resolved 14:22:36Z (the exporters were not set up yet, then were)
