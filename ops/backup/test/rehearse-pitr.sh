#!/bin/bash
# Local rehearsal of the T07 PITR drill (never touches the course server). Starts a throwaway mysql:8.4 container,
# installs the real ops/backup scripts with setup-server.sh, builds a mini shopdb_full, takes a dump with
# souqly-backup.sh, makes 3 orders, the mistake (UPDATE products SET price = 0 WHERE store_id = 201), 3 more orders,
# then runs souqly-pitr-find.sh + souqly-restore-drill.sh --stop/--resume and asserts:
#   1. shopdb_pitr has the old prices and all 7 orders; shopdb_full is unchanged (prices still 0)
#   2. the binlog did not grow during restore + replay (sql_log_bin=0)
#   3. a statement that names shopdb_full.<table> explicitly makes the drill refuse before it writes anything
#      (--rewrite-db alone would run it against production)
#   4. an undecodable binlog makes the drill refuse
# Usage (Git Bash or Linux, Docker running):  bash ops/backup/test/rehearse-pitr.sh > evidence/t07/pitr_rehearsal_local.txt
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE=$(cd "$(dirname "$0")/.." && { pwd -W 2>/dev/null || pwd; })
C=souqly-pitr-rehearsal
IMG=mysql:8.4
RPM=https://repo.mysql.com/yum/mysql-8.4-community/el/9/x86_64/mysql-community-client-8.4.11-1.el9.x86_64.rpm
docker rm -fv "$C" >/dev/null 2>&1 || true
trap 'docker rm -fv "$C" >/dev/null 2>&1 || true' EXIT

echo "# T07 PITR rehearsal, local container ($IMG), $(date -u '+%F %T') UTC"
docker run -d --name "$C" -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -v "$HERE:/src:ro" "$IMG" --server-id=1 --binlog-format=ROW >/dev/null
# wait for the real server (the entrypoint first runs a temporary one without networking)
for _ in $(seq 90); do docker logs "$C" 2>&1 | grep -q "ready for connections.*port: 3306" && break; sleep 2; done
# The server-minimal image has no mysqlbinlog/flock: take mysqlbinlog from the official client rpm of the same series.
docker exec "$C" bash -c "microdnf install -y util-linux cpio >/dev/null 2>&1 && cd /tmp && curl -sfSLO $RPM &&
  rpm2cpio ${RPM##*/} | cpio -idm ./usr/bin/mysqlbinlog 2>/dev/null && cp usr/bin/mysqlbinlog /usr/bin/ && mkdir -p /run/lock"
docker exec -i "$C" bash -s <<'INNER'
set -euo pipefail
fail() { echo "ASSERT FAILED: $*"; exit 1; }
q() { mysql -NBe "$1"; }
echo "mysqld $(q 'SELECT VERSION()'), $(mysqlbinlog --version | awk '{print $1, $3}'), binlog_format=$(q 'SELECT @@binlog_format')"
(cd /src && bash setup-server.sh >/tmp/setup.log 2>&1) || { cat /tmp/setup.log; fail "setup-server.sh"; }
echo "setup-server.sh: $(tail -n 1 /tmp/setup.log)"
mysql <<'SQL'
CREATE DATABASE shopdb_full;
USE shopdb_full;
CREATE TABLE tenants (id INT PRIMARY KEY, name VARCHAR(40));
CREATE TABLE stores (id INT PRIMARY KEY, tenant_id INT, name VARCHAR(40), FOREIGN KEY (tenant_id) REFERENCES tenants(id));
CREATE TABLE products (id INT PRIMARY KEY, store_id INT, price DECIMAL(10,2), FOREIGN KEY (store_id) REFERENCES stores(id));
CREATE TABLE orders (id INT AUTO_INCREMENT PRIMARY KEY, store_id INT, number VARCHAR(20), total DECIMAL(10,2));
INSERT INTO tenants VALUES (1,'t1'),(2,'t2');
INSERT INTO stores VALUES (200,1,'s200'),(201,2,'demo');
INSERT INTO products VALUES (1,200,5.00),(60002,201,10.00),(60003,201,20.00),(60004,201,30.00);
INSERT INTO orders (store_id, number, total) VALUES (201,'S201-00000001',10.00);
SQL
mkdir -p /var/lib/prometheus/node-exporter   # what the prometheus-node-exporter package creates
/usr/local/bin/souqly-backup.sh
echo; echo "## 0. textfile metrics written by the backup (node_exporter textfile collector)"
grep -v '^#' /var/lib/prometheus/node-exporter/souqly_backup.prom | sed 's/^/    /'
grep -q '^souqly_backup_last_dump_bytes [1-9]' /var/lib/prometheus/node-exporter/souqly_backup.prom || fail "metrics"
echo "PASS: metrics file present"; echo
order() { q "INSERT INTO shopdb_full.orders (store_id, number, total) VALUES (201,'$1',$2)"; }
order S201-00000002 10; order S201-00000003 20; order S201-00000004 30
q "UPDATE shopdb_full.products SET price = 0 WHERE store_id = 201"
echo "mistake: UPDATE products SET price = 0 WHERE store_id = 201 at $(date -u '+%T') UTC"
order S201-00000005 10; order S201-00000006 20; order S201-00000007 30
/usr/local/bin/souqly-binlog-copy.sh
LAST=$(ls /backup/binlog | sort | tail -n 1)

echo; echo "## 1. find the bad transaction"
FOUND=$(/usr/local/bin/souqly-pitr-find.sh products "$LAST" | grep 'UPDATE `shopdb_full`.`products`=3')
echo "$FOUND"
STOP=$(sed -E 's/.*STOP=([0-9]+).*/\1/' <<<"$FOUND")
RESUME=$(sed -E 's/.*RESUME=([0-9]+).*/\1/' <<<"$FOUND")

echo; echo "## 2. drill: --target shopdb_pitr --stop $LAST:$STOP --resume $LAST:$RESUME --keep"
/usr/local/bin/souqly-restore-drill.sh --target shopdb_pitr --stop "$LAST:$STOP" --resume "$LAST:$RESUME" --keep 2>&1 |
  grep -v '^WARNING: The option --database' | tee /tmp/drill.txt
grep -q '^binlog:  grew by 0 bytes' /tmp/drill.txt || fail "binlog grew during restore + replay"
[ "$(q "SELECT GROUP_CONCAT(price ORDER BY id) FROM shopdb_pitr.products WHERE store_id=201")" = "10.00,20.00,30.00" ] ||
  fail "prices not recovered"
[ "$(q "SELECT COUNT(*) FROM shopdb_pitr.orders")" = "7" ] || fail "orders after the mistake lost"
[ "$(q "SELECT GROUP_CONCAT(price ORDER BY id) FROM shopdb_full.products WHERE store_id=201")" = "0.00,0.00,0.00" ] ||
  fail "shopdb_full was written"
echo "PASS: shopdb_pitr prices 10/20/30 and 7 orders; shopdb_full untouched (prices still 0); binlog grew 0 bytes"

echo; echo "## 3. a statement naming shopdb_full explicitly (ALTER TABLE shopdb_full.orders ...)"
q "INSERT INTO shopdb_full.orders (store_id, number, total) VALUES (201,'S201-00000008',5)"
mysql shopdb_full -e "ALTER TABLE shopdb_full.orders COMMENT='qualified ddl'"
/usr/local/bin/souqly-binlog-copy.sh >/dev/null
L2=$(ls /backup/binlog | sort | tail -n 1)
echo "what --rewrite-db + --database alone would send to mysql:"
mysqlbinlog --rewrite-db='shopdb_full->shopdb_pitr' --database=shopdb_pitr "/backup/binlog/$L2" 2>/dev/null |
  grep -E '^use|ALTER TABLE' | sed 's/^/    /'
before=$(q "SELECT COUNT(*) FROM shopdb_pitr.orders")
/usr/local/bin/souqly-restore-drill.sh --target shopdb_pitr --until '2030-01-01 00:00:00' 2>&1 | grep -v '^WARNING' >/tmp/neg1.txt || true
cat /tmp/neg1.txt
grep -q 'refusing' /tmp/neg1.txt || fail "no refusal"
[ "$(q "SELECT COUNT(*) FROM shopdb_pitr.orders")" = "$before" ] || fail "drill wrote before refusing"
echo "PASS: refused before the restore started (shopdb_pitr unchanged: $before orders)"

echo; echo "## 4. an undecodable binlog"
head -c 300 /dev/urandom >/backup/binlog/binlog.000099
/usr/local/bin/souqly-restore-drill.sh --target shopdb_pitr --until '2030-01-01 00:00:00' 2>&1 | grep -v '^WARNING' >/tmp/neg2.txt || true
cat /tmp/neg2.txt
grep -q 'refusing' /tmp/neg2.txt || fail "no refusal"
rm -f /backup/binlog/binlog.000099
echo "PASS: refused"
echo; echo "ALL PASS"
INNER
