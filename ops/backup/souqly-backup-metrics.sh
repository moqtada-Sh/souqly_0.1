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
# Alerts (ops/monitoring/prometheus/alerts.yml): time() - last_dump_timestamp > 26 h.
set -euo pipefail
TAG=metrics
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh
OUT_DIR=/var/lib/prometheus/node-exporter
[ -d "$OUT_DIR" ] || exit 0
OUT="$OUT_DIR/souqly_backup.prom"

INFO=$(ls -1 "$DUMPS"/"$DB"-*.sql.gz.info 2>/dev/null | sort | tail -n 1 || true)
{
  echo "# HELP souqly_backup_last_dump_timestamp_seconds Completion time of the newest verified dump."
  echo "# TYPE souqly_backup_last_dump_timestamp_seconds gauge"
  echo "# HELP souqly_backup_last_dump_bytes Size of the newest dump."
  echo "# TYPE souqly_backup_last_dump_bytes gauge"
  echo "# HELP souqly_backup_last_dump_duration_seconds mysqldump duration of the newest dump."
  echo "# TYPE souqly_backup_last_dump_duration_seconds gauge"
  if [ -n "$INFO" ]; then
    echo "souqly_backup_last_dump_timestamp_seconds $(stat -c %Y "$INFO")"
    echo "souqly_backup_last_dump_bytes $(grep '^bytes=' "$INFO" | cut -d= -f2)"
    echo "souqly_backup_last_dump_duration_seconds $(grep '^seconds=' "$INFO" | cut -d= -f2)"
  fi
  echo "# HELP souqly_backup_dumps Dumps kept in $DUMPS."
  echo "# TYPE souqly_backup_dumps gauge"
  echo "souqly_backup_dumps $(ls -1 "$DUMPS"/"$DB"-*.sql.gz 2>/dev/null | wc -l)"
  LAST_BIN=$(ls -1 "$BINLOGS" 2>/dev/null | grep -E '^binlog\.[0-9]+$' | sort | tail -n 1 || true)
  if [ -n "$LAST_BIN" ]; then
    echo "# HELP souqly_backup_last_binlog_copy_timestamp_seconds mtime of the newest copied binlog."
    echo "# TYPE souqly_backup_last_binlog_copy_timestamp_seconds gauge"
    echo "souqly_backup_last_binlog_copy_timestamp_seconds $(stat -c %Y "$BINLOGS/$LAST_BIN")"
  fi
  echo "# HELP souqly_backup_metrics_timestamp_seconds When this file was written."
  echo "# TYPE souqly_backup_metrics_timestamp_seconds gauge"
  echo "souqly_backup_metrics_timestamp_seconds $(date +%s)"
} >"$OUT.$$"
chmod 644 "$OUT.$$"
mv "$OUT.$$" "$OUT"
