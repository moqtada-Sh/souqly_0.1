#!/bin/bash
# Restore drill (T07, §6 step 10): newest (or given) dump -> scratch schema souqly_drill -> verify -> drop.
#   sudo souqly-restore-drill.sh                      full restore of the newest dump
#   sudo souqly-restore-drill.sh --pitr "2026-12-20 14:05:00"   + replay copied binlogs up to that UTC time
#   options: --dump FILE   --keep (do not drop souqly_drill at the end)
# Runs as MySQL root over the socket. sql_log_bin=0 so the restore itself is not written to the binlog
# (otherwise a 7 GB restore would add 7 GB of binlogs). shopdb_full is only read, never written.
set -euo pipefail
TAG=drill
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh
DRILL=souqly_drill
DUMP="" PITR="" KEEP=0
while [ $# -gt 0 ]; do
  case "$1" in
  --dump) DUMP=$2; shift 2 ;;
  --pitr) PITR=$2; shift 2 ;;
  --keep) KEEP=1; shift ;;
  *) die "unknown option $1" ;;
  esac
done
[ "$DRILL" != "$DB" ] || die "refusing to restore over $DB"
[ -n "$DUMP" ] || DUMP=$(ls -1 "$DUMPS"/"$DB"-*.sql.gz | sort | tail -n 1)
[ -f "$DUMP" ] || die "no dump found"
INFO="$DUMP.info"
[ -f "$INFO" ] || die "missing $INFO"
(cd "$(dirname "$DUMP")" && sha256sum -c --quiet "$(basename "$DUMP").sha256") || die "sha256 mismatch: $DUMP"

# Disk preflight: the restored copy needs about the size of shopdb_full (data + indexes) on the datadir, + 20 %.
need_kb=$(mysql -NBe "SELECT CEIL(SUM(data_length+index_length)*1.2/1024) FROM information_schema.tables WHERE table_schema='$DB'")
avail_kb=$(df -Pk /var/lib/mysql | awk 'NR==2 {print $4}')
((avail_kb > need_kb)) || die "not enough disk for the drill: ${avail_kb} KB free, need ${need_kb} KB"

SQLR=(mysql --init-command="SET SESSION sql_log_bin=0")
log "restore $(basename "$DUMP") -> $DRILL"
"${SQLR[@]}" -e "DROP DATABASE IF EXISTS $DRILL; CREATE DATABASE $DRILL"
T0=$(date +%s)
zcat "$DUMP" | "${SQLR[@]}" "$DRILL"
# Events copied from the dump must not run inside the drill copy.
for ev in $(mysql -NBe "SELECT event_name FROM information_schema.events WHERE event_schema='$DRILL'"); do
  "${SQLR[@]}" -e "ALTER EVENT $DRILL.\`$ev\` DISABLE"
done
T1=$(date +%s)
log "restored in $((T1 - T0))s"

if [ -n "$PITR" ]; then
  FROM_FILE=$(grep '^binlog_file=' "$INFO" | cut -d= -f2)
  FROM_POS=$(grep '^binlog_pos=' "$INFO" | cut -d= -f2)
  FROM_N=$(binlog_num "$FROM_FILE")
  FILES=()
  for f in $(ls -1 "$BINLOGS" | grep -E '^binlog\.[0-9]+$' | sort); do
    if (($(binlog_num "$f") >= FROM_N)); then FILES+=("$BINLOGS/$f"); fi
  done
  [ "${#FILES[@]}" -gt 0 ] || die "no copied binlogs from $FROM_FILE on"
  [ "$(basename "${FILES[0]}")" = "$FROM_FILE" ] || die "first copied binlog is $(basename "${FILES[0]}"), expected $FROM_FILE"
  log "replay ${#FILES[@]} binlog(s) from $FROM_FILE:$FROM_POS until '$PITR' UTC"
  # --start-position applies to the first file only; --rewrite-db maps shopdb_full -> souqly_drill
  # (rules are applied before --database, so the filter names the drill schema).
  mysqlbinlog --start-position="$FROM_POS" --stop-datetime="$PITR" \
    --rewrite-db="$DB->$DRILL" --database="$DRILL" "${FILES[@]}" | "${SQLR[@]}"
  log "binlog replay in $(($(date +%s) - T1))s"
fi
T2=$(date +%s)

# Verify: per table, rows in the drill copy vs rows in production with PK <= the copy's max PK.
# (Production keeps growing after the dump, so a plain COUNT(*) would never match.) Single-column PKs only.
echo "table | drill_rows | prod_rows_upto_drill_max_pk | match"
mysql -NBe "SELECT k.table_name, k.column_name FROM information_schema.key_column_usage k
  JOIN (SELECT table_name FROM information_schema.key_column_usage
        WHERE table_schema='$DB' AND constraint_name='PRIMARY' GROUP BY table_name HAVING COUNT(*)=1) s
    ON s.table_name=k.table_name
  WHERE k.table_schema='$DB' AND k.constraint_name='PRIMARY' ORDER BY k.table_name" |
  while read -r t pk; do
    read -r n mx < <(mysql -NBe "SELECT COUNT(*), COALESCE(MAX(\`$pk\`),0) FROM $DRILL.\`$t\`")
    p=$(mysql -NBe "SELECT COUNT(*) FROM $DB.\`$t\` WHERE \`$pk\` <= $mx")
    echo "$t | $n | $p | $([ "$n" = "$p" ] && echo OK || echo DIFF)"
  done

if [ "$KEEP" -eq 0 ]; then
  "${SQLR[@]}" -e "DROP DATABASE $DRILL"
fi
log "OK drill restore=$((T1 - T0))s total=$((T2 - T0))s pitr='${PITR:-none}' keep=$KEEP"
