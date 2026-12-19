# ServerDiskFreeLow / BackupTooOld / BackupMetricsMissing / NodeExporterDown

**Meaning.**
- *ServerDiskFreeLow*: less than 20 % free on the server's `/` for 5 minutes. `/var/lib/mysql`, `/backup` and the
  binlogs share this disk: a full disk stops MySQL and the backups together.
- *BackupTooOld*: the newest verified dump is more than 26 hours old (the nightly dump runs at 00:30 UTC).
- *BackupMetricsMissing*: node_exporter answers, but `souqly_backup.prom` is missing or older than 1 hour
  (`souqly-backup-metrics.sh` runs after every dump and every 15-minute binlog copy).
- *NodeExporterDown*: `127.0.0.1:19100` does not answer: the tunnel was opened without `-L 19100:127.0.0.1:9100`,
  or `prometheus-node-exporter` is stopped on the server.

**Look first (server)**
```bash
df -h / /backup && sudo du -sh /backup/dumps /backup/binlog /var/lib/mysql
sudo tail -20 /var/log/souqly-backup.log
sudo ls -lt /backup/dumps | head
sudo cat /var/lib/prometheus/node-exporter/souqly_backup.prom
systemctl status prometheus-node-exporter --no-pager
```

**Usual causes.** A failed dump (`FAIL` line in the log: disk preflight, lock, mysqldump error); cron not installed;
binlogs piling up (`binlog_expire_logs_seconds` = 30 days, 10+ GB); a restore drill schema left behind
(`shopdb_full_drill`, `shopdb_pitr`: the drill drops it unless `--keep`).

**Fix.** Disk: drop a leftover drill schema (`sudo mysql -e "DROP DATABASE shopdb_pitr"`), let the 7-day dump
retention run, and with approval purge binlogs older than the oldest kept dump (`PURGE BINARY LOGS TO '<that file>'`,
never newer: they are the PITR material). Backup: read the `FAIL` line, fix it, run `sudo /usr/local/bin/souqly-backup.sh`
by hand (not between 00:15 and 01:00 UTC if the cron run is still going). Metrics: `sudo /usr/local/bin/souqly-backup-metrics.sh`.

**Over when** the alert resolves; for a backup, also check the new dump with `sha256sum -c` (the drill does it).
