#!/bin/bash
# Restore drill and point-in-time recovery (T07). Restores a dump into a scratch schema, optionally replays the
# copied binlogs, verifies against production, times every phase (RTO), and drops the scratch schema.
#
#   sudo souqly-restore-drill.sh                       newest dump -> shopdb_full_drill, verify, drop
#   sudo souqly-restore-drill.sh --until "2026-12-20 14:05:00"
#        + replay binlogs from the dump's position up to that UTC time
#   sudo souqly-restore-drill.sh --target shopdb_pitr --stop binlog.000120:4567 --resume binlog.000120:5012 --keep
#        PITR around one bad transaction: replay up to --stop (the bad trx's start), skip it, replay from
#        --resume (the end of the bad trx) to the end of the copied binlogs; keep the schema for inspection
#   sudo souqly-restore-drill.sh --target shopdb_pitr --verify-only [--from TABLE]
#        only the verification, on a copy restored earlier (no restore, no replay, nothing dropped);
#        --from skips the tables before TABLE (alphabetical), e.g. after a verification that stopped half-way
#   other options: --dump FILE
#
# Runs as MySQL root over the socket. Two guarantees, both checked before anything is written:
#   1. sql_log_bin=0 on every session that writes (SQLR): the restore and the replay are not written to the binlog
#      (a 12 GB restore would otherwise add 12 GB of binlogs, be copied to /backup/binlog and replicate).
#      Asserted with SELECT @@session.sql_log_bin, and the binlog growth during the run is printed.
#   2. shopdb_full is only READ (verification), never written. The replay uses --rewrite-db=shopdb_full->TARGET and
#      --database=TARGET, but --rewrite-db only rewrites row events and the default database of statements: a
#      statement that names shopdb_full.table explicitly would still run against production. So every replay range
#      is decoded first (mysqlbinlog -v, same options) and the drill refuses to start if the name shopdb_full
#      appears anywhere in it.
# Before a PITR, run souqly-binlog-copy.sh once so the latest closed binlog is in /backup/binlog.
set -euo pipefail
TAG=drill
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh
TARGET=shopdb_full_drill
DUMP="" UNTIL="" STOP="" RESUME="" KEEP=0 VERIFY_ONLY=0 FROM_TABLE=""
while [ $# -gt 0 ]; do
  case "$1" in
  --dump) DUMP=$2; shift 2 ;;
  --target) TARGET=$2; shift 2 ;;
  --until) UNTIL=$2; shift 2 ;;
  --stop) STOP=$2; shift 2 ;;
  --resume) RESUME=$2; shift 2 ;;
  --keep) KEEP=1; shift ;;
  --verify-only) VERIFY_ONLY=1; shift ;;
  --from) FROM_TABLE=$2; shift 2 ;;
  *) die "unknown option $1" ;;
  esac
done
[[ "$TARGET" =~ ^[a-z0-9_]+$ ]] || die "bad target name"
[ "$TARGET" != "$DB" ] || die "refusing to restore over $DB"
[ -z "$UNTIL" ] || [ -z "$STOP" ] || die "use --until or --stop, not both"
[ -z "$RESUME" ] || [ -n "$STOP" ] || die "--resume needs --stop"
[ -n "$DUMP" ] || DUMP=$(ls -1 "$DUMPS"/"$DB"-*.sql.gz | sort | tail -n 1)
[ -f "$DUMP" ] || die "no dump found"
INFO="$DUMP.info"
[ -f "$INFO" ] || die "missing $INFO"
(cd "$(dirname "$DUMP")" && sha256sum -c --quiet "$(basename "$DUMP").sha256") || die "sha256 mismatch: $DUMP"
FROM_FILE=$(grep '^binlog_file=' "$INFO" | cut -d= -f2)
FROM_POS=$(grep '^binlog_pos=' "$INFO" | cut -d= -f2)
# Tables the dump left out on purpose (souqly-backup.sh IGNORE_TABLES, e.g. events_old): not expected in the copy.
IGNORED=" $(grep '^ignored_tables=' "$INFO" | cut -d= -f2-) "

# Verify. Row counts per table: rows in the copy vs rows in production whose leading primary-key column is <= the
# copy's maximum (production keeps growing after the dump, so a plain COUNT(*) would never match). The maximum is
# taken by a subquery on the copy, so no value is ever pasted into the SQL (text keys such as
# schema_migrations.version work). Composite keys are counted on their leading column when it is AUTO_INCREMENT
# (events: id, occurred_at); otherwise the table is reported as skipped, because rows added after the dump can sort
# below the maximum (idempotency_keys: store_id, idem_key). Then CHECKSUM of the small reference tables (no app
# writes them). Returns the number of failures.
verify() {
  local fails=0 t pk ncols ai n p
  echo
  echo "table | copy_rows | prod_rows_upto_copy_max_key | match"
  while read -r t pk ncols ai; do
    if [ -n "$FROM_TABLE" ] && [[ "$t" < "$FROM_TABLE" ]]; then continue; fi
    if [[ "$IGNORED" == *" $t "* ]]; then
      echo "$t | - | - | skipped (ignored_tables: not in the dump)"
      continue
    fi
    if [ "$(mysql -NBe "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$TARGET' AND table_name='$t'")" != 1 ]; then
      echo "$t | - | - | MISSING in $TARGET"
      fails=$((fails + 1))
      continue
    fi
    if [ "$ncols" -gt 1 ] && [ "$ai" -eq 0 ]; then
      echo "$t | - | - | skipped (composite primary key, leading column $pk is not AUTO_INCREMENT)"
      continue
    fi
    n=$(mysql -NBe "SELECT COUNT(*) FROM \`$TARGET\`.\`$t\`")
    p=$(mysql -NBe "SELECT COUNT(*) FROM \`$DB\`.\`$t\` WHERE \`$pk\` <= (SELECT MAX(\`$pk\`) FROM \`$TARGET\`.\`$t\`)")
    if [ "$n" = "$p" ]; then echo "$t | $n | $p | OK"; else echo "$t | $n | $p | DIFF" && fails=$((fails + 1)); fi
  done < <(mysql -NBe "SELECT k.table_name, k.column_name, s.ncols, (c.extra LIKE '%auto_increment%')
    FROM information_schema.key_column_usage k
    JOIN (SELECT table_name, COUNT(*) AS ncols FROM information_schema.key_column_usage
          WHERE table_schema='$DB' AND constraint_name='PRIMARY' GROUP BY table_name) s ON s.table_name = k.table_name
    JOIN information_schema.columns c
      ON c.table_schema = k.table_schema AND c.table_name = k.table_name AND c.column_name = k.column_name
    WHERE k.table_schema='$DB' AND k.constraint_name='PRIMARY' AND k.ordinal_position = 1 ORDER BY k.table_name")
  echo
  mysql -e "CHECKSUM TABLE \`$DB\`.tenants, \`$TARGET\`.tenants, \`$DB\`.stores, \`$TARGET\`.stores" |
    tee /dev/stderr | awk 'NR > 1 {print $2}' | uniq | wc -l | grep -qx 2 || { echo "checksum: DIFF"; fails=$((fails + 1)); }
  echo "verify:  $fails failure(s)"
  return "$fails"
}

if [ "$VERIFY_ONLY" -eq 1 ]; then
  [ "$(mysql -NBe "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='$TARGET'")" = 1 ] ||
    die "--verify-only: $TARGET does not exist"
  echo "verify-only: $TARGET against $DB (dump $(basename "$DUMP"), ignored:${IGNORED% }) from table '${FROM_TABLE:-first}'"
  if verify; then log "OK verify-only target=$TARGET from='${FROM_TABLE}'"; else die "verify-only target=$TARGET: failures"; fi
  exit 0
fi

# Disk preflight: the restored copy needs about the size of shopdb_full (data + indexes) on the datadir, + 20 %.
need_kb=$(mysql -NBe "SELECT CEIL(SUM(data_length+index_length)*1.2/1024) FROM information_schema.tables WHERE table_schema='$DB'")
avail_kb=$(df -Pk /var/lib/mysql | awk 'NR==2 {print $4}')
((avail_kb > need_kb)) || die "not enough disk: ${avail_kb} KB free, need ${need_kb} KB"

SQLR=(mysql --init-command="SET SESSION sql_log_bin=0")
# Guarantee 1: the writing session really has sql_log_bin=0.
[ "$("${SQLR[@]}" -NBe 'SELECT @@session.sql_log_bin')" = "0" ] || die "sql_log_bin is not 0 in the restore session"
binlog_bytes() { mysql -NBe "SHOW BINARY LOGS" | awk '{s += $2} END {print s + 0}'; }
# A dump of one schema has no USE / CREATE DATABASE (it restores into whatever schema the client names).
if zcat "$DUMP" | head -n 80 | grep -qiE '^(USE |CREATE DATABASE)'; then die "dump names a database: $DUMP"; fi

# Copied binlog files from number $1 to number $2 (inclusive), in order.
binlogs_between() {
  local from=$1 to=$2 f n
  for f in $(ls -1 "$BINLOGS" | grep -E '^binlog\.[0-9]+$' | sort); do
    n=$(binlog_num "$f")
    if ((n >= from && n <= to)); then echo "$BINLOGS/$f"; fi
  done
}
# The replay of one range. FILTER is the same for the guard and for the apply, so what is checked is what runs.
# --skip-gtids (X2, GTID on): without it every replayed transaction carries its original GTID, which this server has
# already executed, so MySQL would skip it SILENTLY and the copy would get nothing. Without the GTID the transaction
# runs as new, and with sql_log_bin=0 it gets no GTID and is not logged. Harmless while gtid_mode is OFF.
FILTER=(--rewrite-db="$DB->$TARGET" --database="$TARGET" --skip-gtids)
replay() { # replay <opts...> -- <files...>
  local opts=() && while [ "$1" != "--" ]; do opts+=("$1") && shift; done && shift
  mysqlbinlog "${opts[@]}" "${FILTER[@]}" "$@" | "${SQLR[@]}"
}
# Guarantee 2: decode the range exactly as it will be replayed (-v adds the decoded rows as ### comments) and refuse
# if shopdb_full appears as a whole word anywhere (statements, table maps, rows). grep -w: shopdb_full_drill is fine.
guard() { # guard <label> <opts...> -- <files...>
  local label=$1 opts=() hits && shift
  while [ "$1" != "--" ]; do opts+=("$1") && shift; done && shift
  # a failed decode prints a marker line that counts as a hit, so it can never pass as "0 lines"
  hits=$({ mysqlbinlog -v "${opts[@]}" "${FILTER[@]}" "$@" || echo "GUARD_DECODE_FAILED"; } |
    grep -cw -e "$DB" -e GUARD_DECODE_FAILED || true)
  [ "$hits" -eq 0 ] || die "replay range '$label' still names $DB on $hits line(s) after --rewrite-db, or could not be decoded: refusing"
  echo "guard:   $label: 0 lines name $DB after rewrite ($(mysqlbinlog -v "${opts[@]}" "${FILTER[@]}" "$@" |
    grep -cE '^### (INSERT|UPDATE|DELETE)' || true) row events, all on $TARGET)"
}
LAST_N=$(ls -1 "$BINLOGS" | grep -E '^binlog\.[0-9]+$' | sort | tail -n 1 | sed 's/.*\.//')
LAST_N=$((10#${LAST_N:-0}))

# Plan and guard every replay range BEFORE the restore starts (fail in seconds, not after the restore).
SEG1=() SEG2=() OPTS1=() OPTS2=()
if [ -n "$UNTIL" ] || [ -n "$STOP" ]; then
  [ -f "$BINLOGS/$FROM_FILE" ] || die "$FROM_FILE (the dump's position) is not in $BINLOGS"
  if [ -n "$UNTIL" ]; then
    mapfile -t SEG1 < <(binlogs_between "$(binlog_num "$FROM_FILE")" "$LAST_N")
    OPTS1=(--start-position="$FROM_POS" --stop-datetime="$UNTIL")
    LABEL1="${#SEG1[@]} file(s) from $FROM_FILE:$FROM_POS until '$UNTIL' UTC"
  else
    SF=${STOP%%:*} SP=${STOP##*:}
    [ -f "$BINLOGS/$SF" ] || die "$SF is not in $BINLOGS (run souqly-binlog-copy.sh first)"
    mapfile -t SEG1 < <(binlogs_between "$(binlog_num "$FROM_FILE")" "$(binlog_num "$SF")")
    OPTS1=(--start-position="$FROM_POS" --stop-position="$SP")
    LABEL1="${#SEG1[@]} file(s) from $FROM_FILE:$FROM_POS to STOP $SF:$SP"
  fi
  guard "$LABEL1" "${OPTS1[@]}" -- "${SEG1[@]}"
  if [ -n "$RESUME" ]; then
    RF=${RESUME%%:*} RP=${RESUME##*:}
    [ -f "$BINLOGS/$RF" ] || die "$RF is not in $BINLOGS"
    mapfile -t SEG2 < <(binlogs_between "$(binlog_num "$RF")" "$LAST_N")
    OPTS2=(--start-position="$RP")
    LABEL2="${#SEG2[@]} file(s) from RESUME $RF:$RP to the end of the copied binlogs"
    guard "$LABEL2" "${OPTS2[@]}" -- "${SEG2[@]}"
  fi
fi

echo "dump:    $(basename "$DUMP")  ($(du -h "$DUMP" | cut -f1)), binlog position $FROM_FILE:$FROM_POS"
echo "target:  $TARGET   started $(date -u '+%F %T') UTC"
B0=$(binlog_bytes)
T0=$(date +%s)
"${SQLR[@]}" -e "DROP DATABASE IF EXISTS \`$TARGET\`; CREATE DATABASE \`$TARGET\`"
zcat "$DUMP" | "${SQLR[@]}" "$TARGET"
# Events copied from the dump must not run inside the scratch copy.
for ev in $(mysql -NBe "SELECT event_name FROM information_schema.events WHERE event_schema='$TARGET'"); do
  "${SQLR[@]}" -e "ALTER EVENT \`$TARGET\`.\`$ev\` DISABLE"
done
T1=$(date +%s)
echo "restore: $((T1 - T0)) s"

if [ "${#SEG1[@]}" -gt 0 ]; then
  echo "replay:  $LABEL1"
  replay "${OPTS1[@]}" -- "${SEG1[@]}"
fi
if [ "${#SEG2[@]}" -gt 0 ]; then
  echo "skip:    $STOP .. $RESUME (the bad transaction)"
  echo "replay:  $LABEL2"
  replay "${OPTS2[@]}" -- "${SEG2[@]}"
fi
T2=$(date +%s)
echo "replay:  $((T2 - T1)) s"
echo "RTO (restore + replay): $((T2 - T0)) s"
B1=$(binlog_bytes)
echo "binlog:  grew by $((B1 - B0)) bytes during restore + replay (the app's own traffic only; sql_log_bin=0)"

VERIFY_FAILS=0
verify || VERIFY_FAILS=$?

if [ "$KEEP" -eq 0 ]; then
  "${SQLR[@]}" -e "DROP DATABASE \`$TARGET\`"
  echo "dropped $TARGET"
fi
[ "$VERIFY_FAILS" -eq 0 ] || die "drill target=$TARGET: verification failed ($VERIFY_FAILS)"
log "OK drill dump=$(basename "$DUMP") target=$TARGET restore=$((T1 - T0))s replay=$((T2 - T1))s binlog_growth=$((B1 - B0)) until='${UNTIL:-}' stop='${STOP:-}' resume='${RESUME:-}' keep=$KEEP"
