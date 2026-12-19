#!/bin/bash
# One-time T07 setup on db102-souqly. Run from the folder that holds these files:  sudo bash setup-server.sh
#   - /backup/dumps, /backup/binlog (root only)
#   - MySQL user souqly_backup (least privilege for mysqldump + binlog flush), password generated HERE,
#     written only to /etc/mysql/souqly-backup.cnf (0600 root) and never printed
#   - scripts installed to /usr/local/bin, shared lib to /usr/local/lib
# Re-running is safe: it rotates the backup user's password and reinstalls the scripts.
# Cron is NOT installed here (only after a successful manual run, see README.md).
# Rollback: sudo bash setup-server.sh --uninstall   (keeps /backup content)
set -euo pipefail
[ "$(id -u)" -eq 0 ] || {
  echo "run with sudo"
  exit 1
}
cd "$(dirname "$0")"
CNF=/etc/mysql/souqly-backup.cnf
BIN=(souqly-backup.sh souqly-binlog-copy.sh souqly-restore-drill.sh souqly-pitr-find.sh souqly-backup-metrics.sh souqly-offsite-export.sh souqly-t07-evidence.sh)

if [ "${1:-}" = "--uninstall" ]; then
  rm -f /etc/cron.d/souqly-backup "$CNF" /usr/local/lib/souqly-backup-lib.sh
  for f in "${BIN[@]}"; do rm -f "/usr/local/bin/$f"; done
  mysql -e "DROP USER IF EXISTS 'souqly_backup'@'localhost'"
  echo "uninstalled (backup files under /backup kept)"
  exit 0
fi

for f in souqly-backup-lib.sh "${BIN[@]}" souqly-backup.cron; do [ -f "$f" ] || {
  echo "missing $f"
  exit 1
}; done
command -v mysqldump >/dev/null && command -v mysqlbinlog >/dev/null || {
  echo "mysqldump/mysqlbinlog not found"
  exit 1
}

install -d -m 700 /backup /backup/dumps /backup/binlog
install -m 644 souqly-backup-lib.sh /usr/local/lib/souqly-backup-lib.sh
for f in "${BIN[@]}"; do install -m 755 "$f" "/usr/local/bin/$f"; done
touch /var/log/souqly-backup.log && chmod 640 /var/log/souqly-backup.log

# Password: 32 random alphanumerics, generated on the server, never echoed.
PW=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)
umask 077
printf '[client]\nuser=souqly_backup\npassword=%s\nhost=localhost\n' "$PW" >"$CNF"
chmod 600 "$CNF"

# Grants = the DB102 kit's backup user, scoped to shopdb_full, plus SHOW_ROUTINE (needed by --routines on 8.x).
# Root connects over the local socket (auth_socket); the password reaches mysql through stdin, not argv.
mysql <<SQL
CREATE USER IF NOT EXISTS 'souqly_backup'@'localhost' IDENTIFIED BY '$PW';
ALTER USER 'souqly_backup'@'localhost' IDENTIFIED BY '$PW';
GRANT RELOAD, PROCESS, REPLICATION CLIENT, BACKUP_ADMIN, SHOW_ROUTINE ON *.* TO 'souqly_backup'@'localhost';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES ON shopdb_full.* TO 'souqly_backup'@'localhost';
SQL
unset PW

mysql --defaults-extra-file="$CNF" -NBe "SELECT CONCAT('connected as ', CURRENT_USER())"
mysql --defaults-extra-file="$CNF" -e "SHOW GRANTS"
df -h /backup /var/lib/mysql
echo "setup OK. Next: sudo /usr/local/bin/souqly-backup.sh (first manual run)"
