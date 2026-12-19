#!/bin/bash
# Read-only export of backup files for the off-site copy (T07). Runs as root through ONE sudoers line
# (/etc/sudoers.d/souqly-offsite: dbadmin may run exactly this script without a password), because /backup is
# root-only (0700) and the binlog copies keep mysql:mysql 0640. It never writes, deletes or runs SQL.
#
#   sudo -n souqly-offsite-export.sh manifest      sha256, size and path of what the off-site copy must hold:
#                                                  the newest KEEP dumps (+ .sha256 + .info) and every copied binlog
#                                                  from the oldest of those dumps' position on
#   sudo -n souqly-offsite-export.sh tar PATH...   a tar stream (stdout) of those paths, relative to /backup;
#                                                  every path is checked against the manifest's name patterns
# Called from the laptop by ops/backup/offsite-pull.sh.
set -euo pipefail
TAG=offsite
# shellcheck source=souqly-backup-lib.sh
source /usr/local/lib/souqly-backup-lib.sh
KEEP=2
ROOT=/backup
PATTERN='^(dumps/shopdb_full-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}\.sql\.gz(\.sha256|\.info)?|binlog/binlog\.[0-9]{6})$'

case "${1:-}" in
manifest)
  mapfile -t DUMPS_KEPT < <(ls -1 "$DUMPS"/"$DB"-*.sql.gz 2>/dev/null | sort | tail -n "$KEEP")
  [ "${#DUMPS_KEPT[@]}" -gt 0 ] || die "no dump in $DUMPS"
  FROM_FILE=$(grep '^binlog_file=' "${DUMPS_KEPT[0]}.info" | cut -d= -f2)
  FROM_N=$(binlog_num "$FROM_FILE")
  for d in "${DUMPS_KEPT[@]}"; do
    # the dump's own sha256 was written right after the dump was verified: it is the reference
    echo "$(cut -d' ' -f1 "$d.sha256")  $(stat -c %s "$d")  dumps/$(basename "$d")"
    for side in "$d.sha256" "$d.info"; do
      echo "$(sha256sum "$side" | cut -d' ' -f1)  $(stat -c %s "$side")  dumps/$(basename "$side")"
    done
  done
  for f in $(ls -1 "$BINLOGS" | grep -E '^binlog\.[0-9]{6}$' | sort); do
    (($(binlog_num "$f") >= FROM_N)) || continue
    echo "$(sha256sum "$BINLOGS/$f" | cut -d' ' -f1)  $(stat -c %s "$BINLOGS/$f")  binlog/$f"
  done
  ;;
tar)
  shift
  [ $# -gt 0 ] || die "tar: no paths"
  for p in "$@"; do
    [[ "$p" =~ $PATTERN ]] || die "refused path: $p"
    [ -f "$ROOT/$p" ] || die "missing: $p"
  done
  tar -C "$ROOT" -cf - -- "$@"
  ;;
*) die "usage: souqly-offsite-export.sh manifest | tar PATH..." ;;
esac
