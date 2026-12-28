#!/bin/bash
# Every 15 minutes: close the current binlog and copy every closed binlog since the OLDEST kept dump to
# /backup/binlog. This interval is the RPO for a lost data directory (docs/backup-recovery.md).
# Binlogs older than the oldest dump are useless for recovery, so they are neither copied nor kept.
set -euo pipefail
TAG=binlog
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh

exec 8>/run/lock/souqly-binlog${LOCK_SUFFIX}.lock
flock -n 8 || {
  log "skip: previous copy still running"
  exit 0
}
[ -r "$CNF" ] || die "missing $CNF (run setup-server.sh)"
mkdir -p "$BINLOGS"

OLDEST_INFO=$(ls -1 "$DUMPS"/"$DB"-*.sql.gz.info 2>/dev/null | sort | head -n 1 || true)
if [ -z "$OLDEST_INFO" ]; then
  log "skip: no dump yet (binlogs are kept from the oldest dump's position on)"
  exit 0
fi
FROM_FILE=$(grep '^binlog_file=' "$OLDEST_INFO" | cut -d= -f2)
FROM_N=$(binlog_num "$FROM_FILE")

bmysql -e "FLUSH BINARY LOGS"
DIR=$(dirname "$(bmysql -NBe 'SELECT @@log_bin_basename')")
mapfile -t LOGS < <(bmysql -NBe "SHOW BINARY LOGS" | awk '{print $1}')
[ "${#LOGS[@]}" -gt 0 ] || die "SHOW BINARY LOGS returned nothing"
CURRENT=${LOGS[-1]}

copied=0
for f in "${LOGS[@]}"; do
  [ "$f" = "$CURRENT" ] && continue # still being written
  (($(binlog_num "$f") >= FROM_N)) || continue
  src="$DIR/$f"
  dst="$BINLOGS/$f"
  if [ ! -f "$dst" ] || [ "$(stat -c %s "$src")" != "$(stat -c %s "$dst")" ]; then
    cp -p "$src" "$dst.part" && mv "$dst.part" "$dst"
    copied=$((copied + 1))
  fi
done

# Drop copies that predate the oldest kept dump.
pruned=0
for p in "$BINLOGS"/*; do
  [ -f "$p" ] || continue
  case "$p" in *.part) continue ;; esac
  n=$(binlog_num "$(basename "$p")")
  if ((n < FROM_N)); then
    rm -f "$p"
    pruned=$((pruned + 1))
  fi
done

# T09: refresh the node_exporter textfile metrics (no-op until node_exporter is installed)
if [ -x /usr/local/bin/souqly-backup-metrics.sh ]; then
  /usr/local/bin/souqly-backup-metrics.sh || log "WARN backup metrics not written"
fi

log "OK copied=$copied pruned=$pruned kept_from=$FROM_FILE open=$CURRENT total=$(du -sh "$BINLOGS" | cut -f1)"
