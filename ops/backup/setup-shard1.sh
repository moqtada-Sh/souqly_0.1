#!/bin/bash
# One-time X1 setup of shard 1's backup on db102-souqly. Run from the folder that holds these files, AFTER
# setup-server.sh (it reuses the installed scripts; this run reinstalls them so the shard1 mode is present):
#   sudo bash setup-shard1.sh
#   - /backup/shard1/dumps, /backup/shard1/binlog (root only)
#   - MySQL user souqly_backup on SHARD 1 (same grants as on shard 0), password generated HERE, written only to
#     /etc/mysql/souqly-backup-shard1.cnf (0600 root, socket /run/mysqld-shard1/mysqld.sock) and never printed
# Cron is NOT installed here: first a manual run, then the cron file (see README.md, "Shard 1").
# Re-running is safe (rotates the password). Rollback: sudo bash setup-shard1.sh --uninstall (keeps /backup/shard1).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || {
  echo "run with sudo"
  exit 1
}
cd "$(dirname "$0")"
SOCK=/run/mysqld-shard1/mysqld.sock
CNF=/etc/mysql/souqly-backup-shard1.cnf
BIN=(souqly-backup.sh souqly-binlog-copy.sh souqly-backup-metrics.sh)

if [ "${1:-}" = "--uninstall" ]; then
  rm -f /etc/cron.d/souqly-backup-shard1 "$CNF"
  mysql -S "$SOCK" -e "DROP USER IF EXISTS 'souqly_backup'@'localhost'"
  echo "shard 1 backup uninstalled (files under /backup/shard1 kept; shard 0's backup untouched)"
  exit 0
fi

[ -S "$SOCK" ] || {
  echo "shard 1 socket $SOCK not found (is mysql-shard1 running?)"
  exit 1
}
for f in souqly-backup-lib.sh "${BIN[@]}" souqly-backup-shard1.cron; do [ -f "$f" ] || {
  echo "missing $f"
  exit 1
}; done

install -d -m 700 /backup /backup/shard1 /backup/shard1/dumps /backup/shard1/binlog
install -m 644 souqly-backup-lib.sh /usr/local/lib/souqly-backup-lib.sh
for f in "${BIN[@]}"; do install -m 755 "$f" "/usr/local/bin/$f"; done

PW=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)
umask 077
printf '[client]\nuser=souqly_backup\npassword=%s\nsocket=%s\n' "$PW" "$SOCK" >"$CNF"
chmod 600 "$CNF"

# root on shard 1 is auth_socket (ops/shard1/setup.sh, users step); the password goes through stdin, not argv
mysql -S "$SOCK" <<SQL
CREATE USER IF NOT EXISTS 'souqly_backup'@'localhost' IDENTIFIED BY '$PW';
ALTER USER 'souqly_backup'@'localhost' IDENTIFIED BY '$PW';
GRANT RELOAD, PROCESS, REPLICATION CLIENT, BACKUP_ADMIN, SHOW_ROUTINE ON *.* TO 'souqly_backup'@'localhost';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES ON shopdb_full.* TO 'souqly_backup'@'localhost';
SQL
unset PW

mysql --defaults-extra-file="$CNF" -NBe "SELECT CONCAT('connected as ', CURRENT_USER(), ' on port ', @@port)"
mysql --defaults-extra-file="$CNF" -NBe "SELECT @@log_bin, @@log_bin_basename"
df -h /backup
echo "setup OK. Next: sudo SOUQLY_BACKUP_INSTANCE=shard1 /usr/local/bin/souqly-backup.sh (first manual run)"
