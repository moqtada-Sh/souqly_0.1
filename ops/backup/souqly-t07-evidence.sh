#!/bin/bash
# Collect T07 evidence into /tmp/souqly-t07-evidence-<utc>.txt (no secrets: the .cnf is shown by mode only).
#   sudo souqly-t07-evidence.sh    then copy the file into evidence/t07/ (scp)
set -uo pipefail
source /usr/local/lib/souqly-backup-lib.sh
OUT=/tmp/souqly-t07-evidence-$(date -u +%Y-%m-%dT%H-%M-%SZ).txt
{
  echo "# Souqly T07 evidence  host=$(hostname)  at=$(date -u '+%F %T') UTC"
  echo; echo "## versions"; mysqldump --version; mysqlbinlog --version
  echo; echo "## disk"; df -h /backup /var/lib/mysql
  echo; echo "## credentials file (mode/owner only)"; stat -c '%A %U:%G %n' "$CNF"
  echo; echo "## backup user grants"; bmysql -e "SHOW GRANTS"
  echo; echo "## binlog settings"
  bmysql -e "SELECT @@log_bin, @@binlog_format, @@sync_binlog, @@binlog_expire_logs_seconds, @@gtid_mode"
  echo; echo "## dumps"; ls -lh --time-style=+'%F %T' "$DUMPS"
  for i in "$DUMPS"/*.info; do [ -f "$i" ] && { echo "--- $i"; cat "$i"; }; done
  echo; echo "## sha256 verification"; (cd "$DUMPS" && sha256sum -c ./*.sha256)
  echo; echo "## dump header (binlog coordinates)"
  last=$(ls -1 "$DUMPS"/"$DB"-*.sql.gz | sort | tail -n 1)
  (zcat "$last" || true) | head -n 40 | grep -E 'CHANGE (MASTER|REPLICATION SOURCE)|Dump completed|Server version'
  echo "--- trailer"; zcat "$last" | tail -n 1
  echo; echo "## copied binlogs"; ls -lh --time-style=+'%F %T' "$BINLOGS" | tail -n 15
  echo; echo "## server binlogs (last 5)"; bmysql -e "SHOW BINARY LOGS" | tail -n 5
  echo; echo "## cron"; cat /etc/cron.d/souqly-backup 2>/dev/null || echo "(not installed)"
  echo; echo "## log (last 40 lines)"; tail -n 40 /var/log/souqly-backup.log
} >"$OUT" 2>&1
chmod 644 "$OUT"
echo "$OUT"
