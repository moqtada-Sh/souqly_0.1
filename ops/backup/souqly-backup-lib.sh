# Shared settings and helpers for the Souqly backup jobs. Installed to /usr/local/lib/souqly-backup-lib.sh.
# Sourced by souqly-backup.sh, souqly-binlog-copy.sh, souqly-restore-drill.sh, souqly-t07-evidence.sh.
DB=shopdb_full
DUMPS=/backup/dumps
BINLOGS=/backup/binlog
KEEP_DAYS=7
# [client] user/password of souqly_backup (root-only, 0600). Created by setup-server.sh; never printed.
CNF=/etc/mysql/souqly-backup.cnf
MIN_FREE_KB=$((10 * 1024 * 1024)) # always keep at least 10 GiB free on /backup

log() { echo "$(date -u '+%F %T') UTC [${TAG:-backup}] $*"; }
die() {
  log "FAIL $*"
  exit 1
}
# mysql / mysqldump as the backup user (option file must be the first argument)
bmysql() { mysql --defaults-extra-file="$CNF" "$@"; }
bmysqldump() { mysqldump --defaults-extra-file="$CNF" "$@"; }
# binlog.000123 -> 123
binlog_num() {
  local n="${1##*.}"
  echo $((10#$n))
}
