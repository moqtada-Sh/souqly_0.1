#!/bin/bash
# Backup metrics for node_exporter's textfile collector (T09). Run at the end of souqly-backup.sh and of
# souqly-binlog-copy.sh, so the file is refreshed every 15 minutes. Reads only /backup; writes one .prom file
# atomically (temp file + mv, as the textfile collector requires). Does nothing if node_exporter is not installed.
#
#   souqly_backup_last_dump_timestamp_seconds   completion time of the newest verified dump (mtime of its .info)
#   souqly_backup_last_dump_bytes               its size (bytes= from the .info)
#   souqly_backup_last_dump_duration_seconds    how long mysqldump took (seconds= from the .info)
#   souqly_backup_dumps                         dumps kept in /backup/dumps
#   souqly_backup_last_binlog_copy_timestamp_seconds  mtime of the newest copied binlog (= when it was closed)
#   souqly_backup_metrics_timestamp_seconds     when this file was written
#   souqly_unit_enabled{unit}                   1 if `systemctl is-enabled` says enabled (comes back after a reboot)
#   souqly_unit_active{unit}                    1 if `systemctl is-active` says active
#     for mysql (shard 0), mysql-replica (X2) and mysql-shard1 (X1); a unit not installed reports 0 for both.
# Alerts (ops/monitoring/prometheus/alerts.yml): time() - last_dump_timestamp > 26 h; a MySQL unit not enabled.
set -euo pipefail
TAG=metrics
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh
OUT_DIR=/var/lib/prometheus/node-exporter
[ -d "$OUT_DIR" ] || exit 0
OUT="$OUT_DIR/souqly_backup${LOCK_SUFFIX/-/_}.prom"
# shard 1's file labels its series db="shard1" (shard 0's stay unlabelled, as the existing alerts and panels expect)
L=
[ -n "$INSTANCE" ] && L="{db=\"$INSTANCE\"}"

INFO=$(ls -1 "$DUMPS"/"$DB"-*.sql.gz.info 2>/dev/null | sort | tail -n 1 || true)
{
  echo "# HELP souqly_backup_last_dump_timestamp_seconds Completion time of the newest verified dump."
  echo "# TYPE souqly_backup_last_dump_timestamp_seconds gauge"
  echo "# HELP souqly_backup_last_dump_bytes Size of the newest dump."
  echo "# TYPE souqly_backup_last_dump_bytes gauge"
  echo "# HELP souqly_backup_last_dump_duration_seconds mysqldump duration of the newest dump."
  echo "# TYPE souqly_backup_last_dump_duration_seconds gauge"
  if [ -n "$INFO" ]; then
    echo "souqly_backup_last_dump_timestamp_seconds${L} $(stat -c %Y "$INFO")"
    echo "souqly_backup_last_dump_bytes${L} $(grep '^bytes=' "$INFO" | cut -d= -f2)"
    echo "souqly_backup_last_dump_duration_seconds${L} $(grep '^seconds=' "$INFO" | cut -d= -f2)"
  fi
  echo "# HELP souqly_backup_dumps Dumps kept in $DUMPS."
  echo "# TYPE souqly_backup_dumps gauge"
  echo "souqly_backup_dumps${L} $(ls -1 "$DUMPS"/"$DB"-*.sql.gz 2>/dev/null | wc -l)"
  LAST_BIN=$(ls -1 "$BINLOGS" 2>/dev/null | grep -E "$BINLOG_RE" | sort | tail -n 1 || true)
  if [ -n "$LAST_BIN" ]; then
    echo "# HELP souqly_backup_last_binlog_copy_timestamp_seconds mtime of the newest copied binlog."
    echo "# TYPE souqly_backup_last_binlog_copy_timestamp_seconds gauge"
    echo "souqly_backup_last_binlog_copy_timestamp_seconds${L} $(stat -c %Y "$BINLOGS/$LAST_BIN")"
  fi
  # 28 Dec: mysql-replica was found 'disabled' (would not have come back after a reboot); this keeps it visible.
  echo "# HELP souqly_unit_enabled 1 if the systemd unit is enabled (starts at boot)."
  echo "# TYPE souqly_unit_enabled gauge"
  echo "# HELP souqly_unit_active 1 if the systemd unit is active."
  echo "# TYPE souqly_unit_active gauge"
  [ -z "$INSTANCE" ] && for u in mysql mysql-replica mysql-shard1; do
    [ "$(systemctl is-enabled "$u" 2>/dev/null || true)" = enabled ] && e=1 || e=0
    [ "$(systemctl is-active "$u" 2>/dev/null || true)" = active ] && a=1 || a=0
    echo "souqly_unit_enabled{unit=\"$u\"} $e"
    echo "souqly_unit_active{unit=\"$u\"} $a"
  done
  echo "# HELP souqly_backup_metrics_timestamp_seconds When this file was written."
  echo "# TYPE souqly_backup_metrics_timestamp_seconds gauge"
  echo "souqly_backup_metrics_timestamp_seconds${L} $(date +%s)"
} >"$OUT.$$"
chmod 644 "$OUT.$$"
mv "$OUT.$$" "$OUT"
