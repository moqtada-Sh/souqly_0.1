# Shared settings and helpers for the Souqly backup jobs. Installed to /usr/local/lib/souqly-backup-lib.sh.
# Sourced by souqly-backup.sh, souqly-binlog-copy.sh, souqly-restore-drill.sh, souqly-t07-evidence.sh.
DB=shopdb_full
DUMPS=/backup/dumps
BINLOGS=/backup/binlog
KEEP_DAYS=7
# [client] user/password of souqly_backup (root-only, 0600). Created by setup-server.sh; never printed.
CNF=/etc/mysql/souqly-backup.cnf
MIN_FREE_KB=$((10 * 1024 * 1024)) # always keep at least 10 GiB free on /backup
# X1: SOUQLY_BACKUP_INSTANCE=shard1 runs the same jobs for shard 1 (port 3308, own socket and binlog), into
# /backup/shard1 with its own backup user, cnf and locks. Unset (the default): shard 0, exactly as before.
INSTANCE=${SOUQLY_BACKUP_INSTANCE:-}
LOCK_SUFFIX=
BINLOG_RE='^binlog\.[0-9]+$'
case "$INSTANCE" in
  "") ;;
  shard1)
    DUMPS=/backup/shard1/dumps
    BINLOGS=/backup/shard1/binlog
    CNF=/etc/mysql/souqly-backup-shard1.cnf
    MIN_FREE_KB=$((2 * 1024 * 1024)) # shard 1 is small: 2 GiB free is plenty
    LOCK_SUFFIX=-shard1
    BINLOG_RE='^shard1-bin\.[0-9]+$'
    ;;
  *)
    echo "unknown SOUQLY_BACKUP_INSTANCE=$INSTANCE (only shard1)" >&2
    exit 1
    ;;
esac

log() { echo "$(date -u '+%F %T') UTC [${TAG:-backup}${INSTANCE:+ $INSTANCE}] $*"; }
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
