#!/usr/bin/env bash
# X1 shard 1 install on db102-souqly. NOT RUN YET: Moqtada runs each step by hand with sudo after approval
# (docs/sharding.md §3, §11 step 3). Usage: sudo bash setup.sh <step>   (steps are idempotent where possible)
#   check     read-only: memory, disk, ports, existing files
#   files     cnf + unit + AppArmor lines in place (copied from this folder in /tmp/shard1)
#   init      mysqld --initialize-insecure into /var/lib/mysql-shard1 (no network: skip_networking in shard1.cnf)
#   start     systemctl start + status + MemoryMax/OOMScoreAdjust check
#   restart   systemctl restart (after `files` changed a cnf) + auth_socket plugin check
#   users     check auth_socket is ACTIVE, run shard1-users.local.sql over the socket (idempotent: safe to re-run),
#             shred it, then lift skip_networking and restart
#   rollback  stop, disable, remove unit/cnf/AppArmor lines/datadir (shard 0 is never touched)
set -euo pipefail
SRC=${SRC:-/tmp/shard1}
SOCK=/run/mysqld-shard1/mysqld.sock
step=${1:-check}
case "$step" in
  check)
    free -h; df -h /
    ss -ltnp | grep -E ':(3306|3307|3308)\b' || true
    systemctl show mysql mysql-replica -p MemoryCurrent -p MemoryMax
    for u in mysql mysql-replica mysql-shard1; do echo "$u: $(systemctl is-enabled "$u" 2>&1) / $(systemctl is-active "$u" 2>&1)"; done
    ls -ld /var/lib/mysql-shard1 /etc/mysql/shard1.cnf 2>/dev/null || echo "no shard1 files yet"
    ;;
  files)
    install -m 644 "$SRC/shard1.cnf" /etc/mysql/shard1.cnf
    install -m 644 "$SRC/shard1-tuning.cnf" /etc/mysql/shard1-tuning.cnf
    install -m 644 "$SRC/mysql-shard1.service" /etc/systemd/system/mysql-shard1.service
    grep -q mysql-shard1 /etc/apparmor.d/local/usr.sbin.mysqld \
      || grep -v '^#' "$SRC/apparmor-local-usr.sbin.mysqld" >> /etc/apparmor.d/local/usr.sbin.mysqld
    apparmor_parser -r /etc/apparmor.d/usr.sbin.mysqld
    systemctl daemon-reload
    ;;
  init)
    test ! -e /var/lib/mysql-shard1 || { echo "datadir exists: refusing"; exit 1; }
    install -d -o mysql -g mysql -m 750 /var/lib/mysql-shard1
    sudo -u mysql /usr/sbin/mysqld --defaults-file=/etc/mysql/shard1.cnf --initialize-insecure
    tail -n 5 /var/log/mysql/shard1-error.log
    ;;
  start)
    systemctl start mysql-shard1
    systemctl --no-pager status mysql-shard1 | head -n 5
    systemctl show mysql-shard1 -p MemoryMax -p OOMScoreAdjust -p Type -p MemoryCurrent
    free -h
    ;;
  restart)
    systemctl restart mysql-shard1
    systemctl --no-pager status mysql-shard1 | head -n 5
    mysql --socket="$SOCK" -uroot -N -e "SELECT plugin_name, plugin_status FROM information_schema.plugins WHERE plugin_name = 'auth_socket'"
    ;;
  users)
    test -f "$SRC/shard1-users.local.sql" || { echo "no $SRC/shard1-users.local.sql"; exit 1; }
    st=$(mysql --socket="$SOCK" -uroot -N -e "SELECT plugin_status FROM information_schema.plugins WHERE plugin_name = 'auth_socket'")
    [ "$st" = "ACTIVE" ] || { echo "auth_socket not loaded (status: '${st:-none}'): run files + restart first"; exit 1; }
    mysql --socket="$SOCK" -uroot < "$SRC/shard1-users.local.sql"
    shred -u "$SRC/shard1-users.local.sql"
    sed -i -E 's/^skip_networking[[:space:]]*=[[:space:]]*ON/# skip_networking lifted after the users step/' /etc/mysql/shard1.cnf
    systemctl restart mysql-shard1
    ss -ltnp | grep ':3308\b'
    ;;
  rollback)
    systemctl disable --now mysql-shard1 || true
    rm -f /etc/systemd/system/mysql-shard1.service /etc/mysql/shard1.cnf /etc/mysql/shard1-tuning.cnf
    sed -i '/mysql-shard1\|mysqld-shard1\|shard1\.cnf\|shard1-tuning\|shard1-error/d' /etc/apparmor.d/local/usr.sbin.mysqld
    apparmor_parser -r /etc/apparmor.d/usr.sbin.mysqld
    systemctl daemon-reload
    rm -rf /var/lib/mysql-shard1
    ;;
  *) echo "unknown step: $step"; exit 2 ;;
esac
