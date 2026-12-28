#!/bin/bash
# Nightly logical backup of shopdb_full (adapted from the DB102 kit's mysql-backup.sh).
#   1. consistent dump (--single-transaction) with the binlog position in its header (--source-data=2)
#   2. verify: gzip integrity + "Dump completed" trailer; sha256 + .info (binlog file/pos, size, duration)
#   3. FLUSH BINARY LOGS and copy the closed binlogs (souqly-binlog-copy.sh) -> point-in-time recovery material
#   4. keep KEEP_DAYS days of dumps; one log line per run in /var/log/souqly-backup.log
set -euo pipefail
TAG=dump
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh

exec 9>/run/lock/souqly-dump${LOCK_SUFFIX}.lock
flock -n 9 || die "another dump is still running"
[ -r "$CNF" ] || die "missing $CNF (run setup-server.sh)"
mkdir -p "$DUMPS" "$BINLOGS"

# Disk preflight: twice the last dump, and never below MIN_FREE_KB.
last=$(ls -1t "$DUMPS"/"$DB"-*.sql.gz 2>/dev/null | head -n 1 || true)
need_kb=$MIN_FREE_KB
if [ -n "$last" ]; then
  twice=$(($(stat -c %s "$last") * 2 / 1024))
  if ((twice > need_kb)); then need_kb=$twice; fi
fi
avail_kb=$(df -Pk "$DUMPS" | awk 'NR==2 {print $4}')
((avail_kb > need_kb)) || die "not enough disk on $DUMPS: ${avail_kb} KB free, need ${need_kb} KB"

STAMP=$(date -u +%F-%H%M)
FILE="$DUMPS/$DB-$STAMP.sql.gz"
TMP="$FILE.part"
START=$(date +%s)

# Tables NOT dumped (space-separated, without the schema). events_old = the pre-partitioning copy of events kept
# until after submission (T06, decision D4): 4+ GB of rows that also live in the partitioned events table.
# A name that does not exist is ignored by mysqldump, so the list can stay after events_old is dropped.
IGNORE_TABLES=${IGNORE_TABLES:-events_old}
IGNORE_ARGS=()
for t in $IGNORE_TABLES; do IGNORE_ARGS+=("--ignore-table=$DB.$t"); done

# --single-transaction: InnoDB snapshot, no table locks (a brief global read lock only to read the binlog position)
# --set-gtid-purged=OFF: the dump restores into any schema on this server (PITR drills use binlog positions)
bmysqldump --single-transaction --source-data=2 --routines --events --triggers --hex-blob \
  --set-gtid-purged=OFF "${IGNORE_ARGS[@]}" "$DB" | gzip -6 >"$TMP"

gzip -t "$TMP" || die "gzip integrity check failed: $TMP"
zcat "$TMP" | tail -n 1 | grep -q "Dump completed" || die "dump cut short (no 'Dump completed'): $TMP"
HEADER=$( (zcat "$TMP" 2>/dev/null || true) | head -n 60)
BINFILE=$(grep -oE "_LOG_FILE='[^']+'" <<<"$HEADER" | head -n 1 | cut -d"'" -f2 || true)
BINPOS=$(grep -oE "_LOG_POS=[0-9]+" <<<"$HEADER" | head -n 1 | cut -d= -f2 || true)
[ -n "$BINFILE" ] && [ -n "$BINPOS" ] || die "no binlog position in the dump header: $TMP"

mv "$TMP" "$FILE"
(cd "$DUMPS" && sha256sum "$(basename "$FILE")" >"$(basename "$FILE").sha256")
SECS=$(($(date +%s) - START))
BYTES=$(stat -c %s "$FILE")
cat >"$FILE.info" <<INFO
file=$(basename "$FILE")
started_utc=$STAMP
seconds=$SECS
bytes=$BYTES
binlog_file=$BINFILE
binlog_pos=$BINPOS
ignored_tables=$IGNORE_TABLES
INFO

# Retention: dumps (and their .sha256/.info) older than KEEP_DAYS days.
find "$DUMPS" -name "$DB-*.sql.gz*" -mtime +"$KEEP_DAYS" -delete

/usr/local/bin/souqly-binlog-copy.sh || log "WARN binlog copy failed (see the next [binlog] line)"

# T09: refresh the node_exporter textfile metrics (no-op until node_exporter is installed)
if [ -x /usr/local/bin/souqly-backup-metrics.sh ]; then
  /usr/local/bin/souqly-backup-metrics.sh || log "WARN backup metrics not written"
fi

log "OK $FILE $(du -h "$FILE" | cut -f1) in ${SECS}s binlog=$BINFILE:$BINPOS"
