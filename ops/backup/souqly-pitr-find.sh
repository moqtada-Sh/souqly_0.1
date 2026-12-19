#!/bin/bash
# Read-only PITR helper (T07): list the transactions in copied binlog(s) that wrote rows to one table, with the
# positions souqly-restore-drill.sh needs to skip one of them.
#
#   sudo souqly-pitr-find.sh products binlog.000298 [binlog.000299 ...]
#
# Prints one line per matching transaction:
#   file  STOP=<start of the transaction>  RESUME=<end of its commit>  utc_time  rows per table
# then use:  souqly-restore-drill.sh --target shopdb_pitr --stop FILE:STOP --resume FILE:RESUME --keep
# Only reads /backup/binlog (the copies), never the server's live binlogs. ROW format, GTID off or on.
set -euo pipefail
TAG=pitr-find
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh
[ $# -ge 2 ] || die "usage: souqly-pitr-find.sh <table> <binlog file> [more files]"
TABLE=$1
shift
[[ "$TABLE" =~ ^[a-z0-9_]+$ ]] || die "bad table name"
for f in "$@"; do
  [[ "$f" =~ ^binlog\.[0-9]+$ ]] || die "bad binlog name $f"
  [ -f "$BINLOGS/$f" ] || die "$f is not in $BINLOGS (run souqly-binlog-copy.sh first)"
  mysqlbinlog -v --base64-output=DECODE-ROWS "$BINLOGS/$f" | awk -v file="$f" -v want="\`$DB\`.\`$TABLE\`" '
    /^# at [0-9]+$/ { at = $3; next }
    # a transaction starts at its (Anonymous_)GTID event: header "#yymmdd hh:mm:ss server id ... Anonymous_GTID ..."
    /^#[0-9]{6} / && /(Anonymous_GTID|[[:space:]]GTID[[:space:]])/ {
      start = at; day = substr($1, 2); tim = $2; hit = 0; split("", rows); next
    }
    /^### (INSERT INTO|UPDATE|DELETE FROM) / {
      t = ($2 == "UPDATE") ? $3 : $4
      rows[$2 " " t]++
      if (t == want) hit = 1
      next
    }
    /^#[0-9]{6} / && /[[:space:]]Xid = / {
      if (hit) {
        match($0, /end_log_pos [0-9]+/)
        endpos = substr($0, RSTART + 12, RLENGTH - 12)
        s = ""
        for (k in rows) s = s " " k "=" rows[k]
        printf "%s  STOP=%s  RESUME=%s  20%s-%s-%s %s UTC %s\n", file, start, endpos,
          substr(day, 1, 2), substr(day, 3, 2), substr(day, 5, 2), tim, s
      }
      hit = 0
    }'
done
