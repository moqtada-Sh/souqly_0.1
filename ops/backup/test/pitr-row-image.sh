#!/bin/bash
# The PITR finding of 19 Dec 2026, reproduced on a throwaway mysql:8.4 container (never the course server).
# Scenario = the real drill in small: products with the real column order, events_old left out of the dump, a dump,
# one checkout, THE MISTAKE (UPDATE products SET price = 0 WHERE store_id = 201), then a checkout that touches the
# stock of product 60002 (one of the damaged rows), then the drill with --stop/--resume around the mistake.
# Run once with binlog_row_image=FULL and once with MINIMAL:
#   FULL    : the later checkout's row event carries the whole row (price = 0 included), so the replay writes
#             price = 0 back into 60002 although the mistake was skipped. The bad transaction's own before-images
#             hold the old prices: db/t07/pitr-before-image.sh builds the repair from them (asserted: 3/3 rows).
#   MINIMAL : the later row event carries only the PK and the changed column (stock_qty): skipping the mistake is
#             enough. But the mistake's before-image carries only the PK, so a repair from before-images is impossible
#             (pitr-before-image.sh refuses).
# Also checks the drill's verification: events_old is "skipped (ignored_tables)", and --verify-only --from works.
#   bash ops/backup/test/pitr-row-image.sh > evidence/t07/pitr_row_image_local_2026-12-19.txt
set -euo pipefail
export MSYS_NO_PATHCONV=1
BK=$(cd "$(dirname "$0")/.." && { pwd -W 2>/dev/null || pwd; })
T7=$(cd "$(dirname "$0")/../../../db/t07" && { pwd -W 2>/dev/null || pwd; })
RPM=https://repo.mysql.com/yum/mysql-8.4-community/el/9/x86_64/mysql-community-client-8.4.11-1.el9.x86_64.rpm
echo "# PITR and binlog_row_image, local mysql:8.4 container, $(date -u '+%F %T') UTC"
for IMAGE in FULL MINIMAL; do
  C=souqly-rowimage-$(echo "$IMAGE" | tr A-Z a-z)
  docker rm -fv "$C" >/dev/null 2>&1 || true
  trap 'docker rm -fv souqly-rowimage-full souqly-rowimage-minimal >/dev/null 2>&1 || true' EXIT
  docker run -d --name "$C" -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -v "$BK:/src:ro" -v "$T7:/t07:ro" mysql:8.4 \
    --server-id=1 --binlog-format=ROW --binlog-row-image="$IMAGE" >/dev/null
  for _ in $(seq 90); do docker logs "$C" 2>&1 | grep -q "ready for connections.*port: 3306" && break; sleep 2; done
  docker exec "$C" bash -c "microdnf install -y util-linux cpio >/dev/null 2>&1 && cd /tmp && curl -sfSLO $RPM &&
    rpm2cpio ${RPM##*/} | cpio -idm ./usr/bin/mysqlbinlog 2>/dev/null && cp usr/bin/mysqlbinlog /usr/bin/ && mkdir -p /run/lock"
  echo; echo "################ binlog_row_image=$IMAGE ################"
  docker exec -i -e IMAGE="$IMAGE" "$C" bash -s <<'INNER'
set -euo pipefail
fail() { echo "ASSERT FAILED: $*"; exit 1; }
q() { mysql -NBe "$1"; }
(cd /src && bash setup-server.sh >/dev/null 2>&1) || fail "setup-server.sh"
echo "server: $(q 'SELECT VERSION(), @@binlog_format, @@binlog_row_image')"
mysql <<'SQL'
CREATE DATABASE shopdb_full;
USE shopdb_full;
CREATE TABLE stores (id INT PRIMARY KEY, name VARCHAR(40));
CREATE TABLE products (id BIGINT UNSIGNED PRIMARY KEY, tenant_id INT UNSIGNED, store_id INT UNSIGNED, sku VARCHAR(40),
  title VARCHAR(200), category VARCHAR(60), price DECIMAL(10,2), stock_qty INT, is_active TINYINT(1), created_at DATETIME);
CREATE TABLE orders (id INT AUTO_INCREMENT PRIMARY KEY, store_id INT, number VARCHAR(20), total DECIMAL(10,2));
CREATE TABLE events_old (id INT PRIMARY KEY, v INT);
CREATE TABLE schema_migrations (version VARCHAR(100) PRIMARY KEY, checksum CHAR(64));
CREATE TABLE events (id BIGINT AUTO_INCREMENT, occurred_at DATETIME, store_id INT, PRIMARY KEY (id, occurred_at));
CREATE TABLE idempotency_keys (store_id INT, idem_key VARCHAR(64), PRIMARY KEY (store_id, idem_key));
INSERT INTO schema_migrations VALUES ('000_schema_migrations','x'),('018_events_add_partition_2027_04','y');
INSERT INTO events (occurred_at, store_id) VALUES (NOW(),201),(NOW(),201);
INSERT INTO idempotency_keys VALUES (201,'k1');
INSERT INTO stores VALUES (200,'s200'),(201,'demo');
INSERT INTO products VALUES (1,1,200,'OTHER','o','c',5.00,10,1,NOW()),
  (60002,2,201,'DEMO-0001','a','c',10.00,100,1,NOW()),(60003,2,201,'DEMO-0002','b','c',20.00,100,1,NOW()),
  (60004,2,201,'DEMO-0003','c','c',30.00,100,1,NOW());
INSERT INTO events_old VALUES (1,1);
SQL
/usr/local/bin/souqly-backup.sh >/dev/null
checkout() { # checkout <number> <product>: one transaction, like the app (order + stock decrement)
  mysql shopdb_full -e "START TRANSACTION; INSERT INTO orders (store_id, number, total)
    SELECT 201, '$1', price + 5 FROM products WHERE id = $2 AND store_id = 201;
    UPDATE products SET stock_qty = stock_qty - 1 WHERE id = $2 AND store_id = 201; COMMIT;"
}
checkout S201-00000002 60003
q "UPDATE shopdb_full.products SET price = 0 WHERE store_id = 201"
checkout S201-00000003 60002          # touches a damaged row after the mistake
/usr/local/bin/souqly-binlog-copy.sh >/dev/null
LAST=$(ls /backup/binlog | sort | tail -n 1)
FOUND=$(/usr/local/bin/souqly-pitr-find.sh products "$LAST" | grep 'UPDATE `shopdb_full`.`products`=3')
STOP=$(sed -E 's/.*STOP=([0-9]+).*/\1/' <<<"$FOUND"); RESUME=$(sed -E 's/.*RESUME=([0-9]+).*/\1/' <<<"$FOUND")
echo "bad transaction: $LAST:$STOP-$RESUME"
echo; echo "== the later checkout's row event for 60002, as decoded (price is @7, stock_qty @8):"
mysqlbinlog -v --base64-output=DECODE-ROWS --start-position="$RESUME" "/backup/binlog/$LAST" 2>/dev/null |
  grep -A22 '^### UPDATE `shopdb_full`.`products`' | grep -E '^### (UPDATE|WHERE|SET)|@(1|7|8)=' | sed 's/^/    /'

echo; echo "== drill --stop/--resume --keep"
/usr/local/bin/souqly-restore-drill.sh --target shopdb_pitr --stop "$LAST:$STOP" --resume "$LAST:$RESUME" --keep 2>&1 |
  grep -vE '^WARNING: The option --database|^(Table|shopdb_)' | grep -E 'guard|RTO|binlog:|\||verify:|OK drill|FAIL' | sed 's/^/    /'
P=$(q "SELECT GROUP_CONCAT(CONCAT(sku,'=',price) ORDER BY id) FROM shopdb_pitr.products WHERE store_id=201")
echo "shopdb_pitr prices: $P"
if [ "$IMAGE" = FULL ]; then
  [ "$P" = "DEMO-0001=0.00,DEMO-0002=20.00,DEMO-0003=30.00" ] || fail "expected the FULL-image effect on 60002"
  echo "REPRODUCED: 60002 is 0.00 in the copy although the mistake was skipped (FULL after-image of the later checkout)"
else
  [ "$P" = "DEMO-0001=10.00,DEMO-0002=20.00,DEMO-0003=30.00" ] || fail "expected all prices recovered"
  echo "MINIMAL: all prices recovered (the later row event only carries id + stock_qty)"
fi
[ "$(q "SELECT stock_qty FROM shopdb_pitr.products WHERE id=60002")" = 99 ] || fail "stock of 60002"
echo "stock of 60002 in the copy: 99 (the later checkout survived)"

echo; echo "== --verify-only --from orders (no restore)"
/usr/local/bin/souqly-restore-drill.sh --target shopdb_pitr --verify-only --from orders 2>&1 | grep -vE '^(Table|shopdb_)' | sed 's/^/    /'
echo; echo "== --verify-only on every table (text key, composite keys)"
/usr/local/bin/souqly-restore-drill.sh --target shopdb_pitr --verify-only 2>&1 | grep -vE '^(Table|shopdb_)' | tee /tmp/v.txt | sed 's/^/    /'
grep -q '^schema_migrations | 2 | 2 | OK' /tmp/v.txt || fail "text primary key"
grep -q '^events | 2 | 2 | OK' /tmp/v.txt || fail "composite key with AUTO_INCREMENT"
grep -q '^idempotency_keys | - | - | skipped (composite' /tmp/v.txt || fail "composite key without AUTO_INCREMENT"
grep -q 'verify:  0 failure' /tmp/v.txt || fail "verify failures"

echo; echo "== repair from the bad transaction's before-images (db/t07/pitr-before-image.sh)"
if EXPECT=3 bash /t07/pitr-before-image.sh "$LAST" "$STOP" "$RESUME" >/tmp/repair.sql 2>/tmp/refused.txt; then
  [ "$IMAGE" = FULL ] || fail "MINIMAL should not allow a before-image repair"
  grep -E 'SELECT [0-9]+ AS id' /tmp/repair.sql | head -3 | sed 's/^/    /'
  mysql --table </tmp/repair.sql >/tmp/repair.out
  grep -E 'rows_changed|OK:' -A2 /tmp/repair.out | grep -E '^\| [0-9O]' | sed 's/^/    /'
  P2=$(q "SELECT GROUP_CONCAT(CONCAT(sku,'=',price) ORDER BY id) FROM shopdb_full.products WHERE store_id=201")
  [ "$P2" = "DEMO-0001=10.00,DEMO-0002=20.00,DEMO-0003=30.00" ] || fail "repair: $P2"
  echo "shopdb_full after the repair: $P2 (3 rows, guard = 3, committed)"
else
  [ "$IMAGE" = MINIMAL ] || { cat /tmp/refused.txt; fail "FULL: before-image repair refused"; }
  sed 's/^/    /' /tmp/refused.txt | head -3
  echo "MINIMAL: no before-image to repair from (refused, nothing generated)"
fi
echo "PASS ($IMAGE)"
INNER
  docker rm -fv "$C" >/dev/null
done
echo; echo "ALL PASS"
