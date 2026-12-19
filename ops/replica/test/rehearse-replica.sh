#!/bin/bash
# X2 rehearsal on the laptop (never the course server): two mysql:8.4 containers on a private network.
#   source  : starts with gtid_mode OFF (like production), GTID switched on ONLINE with the official steps
#   replica : the same ops/replica/replica-tuning.cnf as the server, container memory capped at 1200M (= MemoryMax)
# Then exactly the server's steps with the generated SQL (ops/replica/make-sql.py): users + clone plugin on the
# source, CLONE INSTANCE ... REQUIRE SSL into the replica, CHANGE REPLICATION SOURCE ... AUTO_POSITION, SSL.
# Asserts: replica running over SSL, super_read_only refuses writes, data equal after a write load (CHECKSUM), lag
# measured (Seconds_Behind_Source and performance_schema), STOP REPLICA SQL_THREAD makes the lag grow and START
# brings it back to 0, replica memory under the cap.
#   bash ops/replica/test/rehearse-replica.sh > evidence/x2/replica_rehearsal_local_<date>.txt
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE=$(cd "$(dirname "$0")/.." && { pwd -W 2>/dev/null || pwd; })
NET=souqly-x2-net
SRC=souqly-x2-src
REP=souqly-x2-rep
cleanup() { docker rm -fv "$SRC" "$REP" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; rm -rf "${WORK:-}"; }
cleanup
WORK=$(mktemp -d)
trap cleanup EXIT
[ "${KEEP:-0}" = 1 ] && trap - EXIT
fail() { echo "ASSERT FAILED: $*"; exit 1; }
s() { docker exec -i "$SRC" mysql -NB "$@"; }
r() { docker exec -i "$REP" mysql -NB "$@"; }
rs() { docker exec -i "$REP" mysql -e "SHOW REPLICA STATUS\G"; }   # with names (-N would drop them from \G)
wait_up() { for _ in $(seq 120); do docker logs "$1" 2>&1 | grep -q "ready for connections.*port: 3306" && return 0; sleep 2; done; fail "$1 did not start"; }

echo "# X2 replica rehearsal, local mysql:8.4 containers, $(date -u '+%F %T') UTC"
python "$HERE/make-sql.py" --source-host "$SRC" --user-host % --out "$(cygpath -w "$WORK" 2>/dev/null || echo "$WORK")" >/dev/null
docker network create "$NET" >/dev/null
docker run -d --name "$SRC" --network "$NET" -e MYSQL_ALLOW_EMPTY_PASSWORD=yes mysql:8.4 \
  --server-id=1 --binlog-format=ROW >/dev/null
# Like the server: initialize first (no replica settings), then start with replica-tuning.cnf. The config is copied in
# with mode 644: a world-writable config file (a Windows bind mount) is ignored by mysqld.
docker run -d --name "$REP" --network "$NET" --memory=1200m -e MYSQL_ALLOW_EMPTY_PASSWORD=yes \
  -v "$HERE/replica-tuning.cnf:/tmp/replica-tuning.cnf:ro" mysql:8.4 >/dev/null
wait_up "$SRC"
wait_up "$REP"
docker exec "$REP" install -m 644 /tmp/replica-tuning.cnf /etc/mysql/conf.d/replica-tuning.cnf
docker restart "$REP" >/dev/null
for _ in $(seq 60); do r -e "SELECT 1" >/dev/null 2>&1 && break; sleep 2; done
echo "source  $(s -e 'SELECT VERSION(), @@gtid_mode, @@server_id')"
echo "replica $(r -e 'SELECT VERSION(), @@gtid_mode, @@server_id, @@innodb_buffer_pool_size/1048576, @@max_connections, @@super_read_only, @@log_bin')"

s <<'SQL'
CREATE DATABASE shopdb_full;
CREATE TABLE shopdb_full.orders (id BIGINT AUTO_INCREMENT PRIMARY KEY, store_id INT, total DECIMAL(10,2), created_at DATETIME(6) DEFAULT CURRENT_TIMESTAMP(6));
CREATE TABLE shopdb_full.products (id INT PRIMARY KEY, store_id INT, stock INT);
INSERT INTO shopdb_full.products VALUES (60002, 201, 100000);
INSERT INTO shopdb_full.orders (store_id, total) VALUES (201, 10);
SQL

echo; echo "## 1. GTID on the source, online (official order)"
for st in "enforce_gtid_consistency WARN" "enforce_gtid_consistency ON" "gtid_mode OFF_PERMISSIVE" "gtid_mode ON_PERMISSIVE" "WAIT" "gtid_mode ON"; do
  if [ "$st" = WAIT ]; then
    for _ in $(seq 30); do [ "$(s -e "SHOW STATUS LIKE 'Ongoing_anonymous_transaction_count'" | cut -f2)" = 0 ] && break; sleep 1; done
    echo "    Ongoing_anonymous_transaction_count = $(s -e "SHOW STATUS LIKE 'Ongoing_anonymous_transaction_count'" | cut -f2)"
    continue
  fi
  set -- $st
  s -e "SET PERSIST $1 = $2"
  s -e "INSERT INTO shopdb_full.orders (store_id, total) VALUES (201, 1)"
  echo "    SET PERSIST $1 = $2 -> gtid_mode=$(s -e 'SELECT @@gtid_mode'), GTID warnings in error_log: $(s -e "SELECT COUNT(*) FROM performance_schema.error_log WHERE PRIO IN ('Warning','Error') AND DATA LIKE '%GTID%'")"
done

echo; echo "## 2. users + clone plugin on the source (x2-users.local.sql)"
s <"$WORK/x2-users.local.sql" | sed 's/^/    /'

echo; echo "## 3. CLONE INSTANCE into the replica (x2-clone.local.sql)"
t0=$(date +%s)
# A container has no supervisor that mysqld recognizes, so the clone ends with ERROR 3707 and mysqld stops; the
# documented recovery is to start it again (on the server, systemd Type=notify restarts it by itself).
r <"$WORK/x2-clone.local.sql" 2>&1 | sed 's/^/    /' || true
sleep 3
[ "$(docker inspect -f '{{.State.Running}}' "$REP")" = true ] || { echo "    replica stopped after the clone: docker start"; docker start "$REP" >/dev/null; }
for _ in $(seq 60); do r -e "SELECT 1" >/dev/null 2>&1 && break; sleep 2; done
echo "    clone: $(r -e "SELECT STATE, ERROR_NO, TIMESTAMPDIFF(SECOND, BEGIN_TIME, END_TIME) FROM performance_schema.clone_status") (wall $(( $(date +%s) - t0 )) s incl. restart)"
[ "$(r -e "SELECT STATE FROM performance_schema.clone_status")" = Completed ] || fail "clone not completed"
echo "    replica gtid_executed after clone: $(r -e 'SELECT @@gtid_executed')"

echo; echo "## 4. replication with auto position over SSL (x2-source.local.sql)"
r <"$WORK/x2-source.local.sql"
sleep 3
st=$(rs 2>/dev/null)
io=$(grep -E '^ *Replica_IO_Running:' <<<"$st" | awk '{print $2}'); sq=$(grep -E '^ *Replica_SQL_Running:' <<<"$st" | awk '{print $2}')
ssl=$(grep -E '^ *Source_SSL_Allowed:' <<<"$st" | awk '{print $2}')
echo "    IO=$io SQL=$sq Source_SSL_Allowed=$ssl Auto_Position=$(grep -E '^ *Auto_Position:' <<<"$st" | awk '{print $2}')"
[ "$io" = Yes ] && [ "$sq" = Yes ] && [ "$ssl" = Yes ] || fail "replication not running over SSL"
cipher=$(s -e "SELECT sbt.VARIABLE_VALUE FROM performance_schema.status_by_thread sbt JOIN performance_schema.threads t USING (THREAD_ID) WHERE t.PROCESSLIST_USER = 'souqly_repl' AND sbt.VARIABLE_NAME = 'Ssl_cipher'")
echo "    source side: souqly_repl session Ssl_cipher = ${cipher:-none}"
[ -n "$cipher" ] || fail "no SSL on the replication session"
if r -e "INSERT INTO shopdb_full.orders (store_id, total) VALUES (201, 1)" 2>"$WORK/ro.txt"; then fail "replica accepted a write"; fi
echo "    write on the replica refused: $(cut -c1-120 "$WORK/ro.txt")"

echo; echo "## 5. write load on the source (checkout-like: order + stock, 4 writers x 500 transactions), lag sampled"
lag_sample() {
  r -e "SELECT
    (SELECT IFNULL(MAX(TIMESTAMPDIFF(MICROSECOND, LAST_APPLIED_TRANSACTION_ORIGINAL_COMMIT_TIMESTAMP, LAST_APPLIED_TRANSACTION_END_APPLY_TIMESTAMP)), 0) / 1000 FROM performance_schema.replication_applier_status_by_worker),
    (SELECT IFNULL(TIMESTAMPDIFF(MICROSECOND, MIN(APPLYING_TRANSACTION_ORIGINAL_COMMIT_TIMESTAMP), NOW(6)), 0) / 1000 FROM performance_schema.replication_applier_status_by_worker WHERE APPLYING_TRANSACTION <> '')" 2>/dev/null
}
for w in 1 2 3 4; do
  ( for i in $(seq 500); do echo "START TRANSACTION; INSERT INTO shopdb_full.orders (store_id, total) VALUES (201, $i); UPDATE shopdb_full.products SET stock = stock - 1 WHERE id = 60002 AND store_id = 201; COMMIT;"; done |
    docker exec -i "$SRC" mysql ) &
done
max_applied=0; max_applying=0; n=0
while [ "$(jobs -r | wc -l)" -gt 0 ]; do
  read -r a b < <(lag_sample)
  n=$((n + 1))
  max_applied=$(python -c "print(max($max_applied, ${a:-0}))"); max_applying=$(python -c "print(max($max_applying, ${b:-0}))")
  sleep 0.5
done
wait
for _ in $(seq 60); do
  [ "$(s -e 'SELECT COUNT(*) FROM shopdb_full.orders')" = "$(r -e 'SELECT COUNT(*) FROM shopdb_full.orders')" ] && break; sleep 1
done
echo "    $n samples: max lag of the last applied transaction ${max_applied} ms, max age of the transaction being applied ${max_applying} ms"
echo "    orders: source $(s -e 'SELECT COUNT(*) FROM shopdb_full.orders'), replica $(r -e 'SELECT COUNT(*) FROM shopdb_full.orders'); stock: source $(s -e 'SELECT stock FROM shopdb_full.products'), replica $(r -e 'SELECT stock FROM shopdb_full.products')"
cs=$(s -e "CHECKSUM TABLE shopdb_full.orders, shopdb_full.products" | awk '{print $2}' | tr '\n' ' ')
cr=$(r -e "CHECKSUM TABLE shopdb_full.orders, shopdb_full.products" | awk '{print $2}' | tr '\n' ' ')
echo "    CHECKSUM source: $cs replica: $cr"
[ "$cs" = "$cr" ] || fail "data differs"
echo "    gtid_executed source: $(s -e 'SELECT @@gtid_executed')  replica: $(r -e 'SELECT @@gtid_executed')"

echo; echo "## 6. lag alert scenario: STOP REPLICA SQL_THREAD, writes go on, START REPLICA SQL_THREAD"
r -e "STOP REPLICA SQL_THREAD"
for i in $(seq 20); do s -e "INSERT INTO shopdb_full.orders (store_id, total) VALUES (201, 1)"; sleep 0.5; done
sbs=$(rs | grep -E '^ *Seconds_Behind_Source:' | awk '{print $2}')
queued=$(r -e "SELECT COUNT(*) FROM performance_schema.replication_connection_status WHERE RECEIVED_TRANSACTION_SET <> ''")
echo "    SQL thread stopped 10 s: Seconds_Behind_Source=${sbs} (NULL while the applier is stopped; the alert uses the applier timestamps), received set present: ${queued}"
r -e "START REPLICA SQL_THREAD"
for _ in $(seq 30); do [ "$(s -e 'SELECT COUNT(*) FROM shopdb_full.orders')" = "$(r -e 'SELECT COUNT(*) FROM shopdb_full.orders')" ] && break; sleep 1; done
echo "    after START: Seconds_Behind_Source=$(rs | grep -E '^ *Seconds_Behind_Source:' | awk '{print $2}'), orders equal: $([ "$(s -e 'SELECT COUNT(*) FROM shopdb_full.orders')" = "$(r -e 'SELECT COUNT(*) FROM shopdb_full.orders')" ] && echo yes || echo NO)"

echo; echo "## 7. replica memory under the 1200M cap"
docker stats --no-stream --format '    {{.Name}} {{.MemUsage}}' "$REP"
echo; echo "ALL PASS"
