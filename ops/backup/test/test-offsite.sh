#!/bin/bash
# Local test of the off-site pull (never touches the course server): a throwaway mysql:8.4 container plays the
# server (setup-server.sh, 3 dumps, binlog copies, souqly-offsite-export.sh), offsite-pull.sh pulls through
# `docker exec` instead of ssh into a temp folder. Asserts: first pull = newest 2 dumps + their binlogs, all sha256 OK;
# second pull downloads nothing; a corrupted local file is detected and fetched again; after a new dump the oldest
# dump and the binlogs it alone needed are pruned; a path outside the patterns is refused by the export script.
#   bash ops/backup/test/test-offsite.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE=$(cd "$(dirname "$0")/.." && { pwd -W 2>/dev/null || pwd; })
C=souqly-offsite-test
DEST=$(mktemp -d)
docker rm -fv "$C" >/dev/null 2>&1 || true
trap 'docker rm -fv "$C" >/dev/null 2>&1 || true; rm -rf "$DEST"' EXIT
fail() { echo "ASSERT FAILED: $*"; exit 1; }
docker run -d --name "$C" -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -v "$HERE:/src:ro" mysql:8.4 --server-id=1 >/dev/null
# wait for the real server (the entrypoint first runs a temporary one without networking)
for _ in $(seq 90); do docker logs "$C" 2>&1 | grep -q "ready for connections.*port: 3306" && break; sleep 2; done
RPM=https://repo.mysql.com/yum/mysql-8.4-community/el/9/x86_64/mysql-community-client-8.4.11-1.el9.x86_64.rpm
docker exec "$C" bash -c "microdnf install -y util-linux cpio tar >/dev/null 2>&1 && cd /tmp && curl -sfSLO $RPM &&
  rpm2cpio ${RPM##*/} | cpio -idm ./usr/bin/mysqlbinlog 2>/dev/null && cp usr/bin/mysqlbinlog /usr/bin/"
docker exec "$C" bash -c 'mkdir -p /run/lock; cd /src && bash setup-server.sh >/dev/null &&
  mysql -e "CREATE DATABASE shopdb_full; CREATE TABLE shopdb_full.t (id INT PRIMARY KEY, v INT); INSERT INTO shopdb_full.t VALUES (1,1)"'
# three dumps with distinct stamps: run the real backup, then rename its files to an older stamp
dump_as() { # dump_as <stamp>
  docker exec "$C" bash -c "mysql -e 'INSERT INTO shopdb_full.t SELECT MAX(id)+1, 1 FROM shopdb_full.t' && /usr/local/bin/souqly-backup.sh >/dev/null &&
    cd /backup/dumps && f=\$(ls -1 shopdb_full-*.sql.gz | sort | tail -n 1) && n=shopdb_full-$1.sql.gz &&
    if [ \"\$f\" != \"\$n\" ]; then mv \$f \$n && mv \$f.info \$n.info && sed -i \"s/^file=.*/file=\$n/\" \$n.info && sha256sum \$n > \$n.sha256 && rm -f \$f.sha256; fi"
}
dump_as 2026-12-17-0030; dump_as 2026-12-18-0030; dump_as 2026-12-19-0030
docker exec "$C" bash -c 'ls /backup/dumps; ls /backup/binlog | tr "\n" " "; echo'
pull() { SOUQLY_SSH_CMD="docker exec -i $C bash -c" SOUQLY_EXPORT=/usr/local/bin/souqly-offsite-export.sh \
  SOUQLY_OFFSITE_DIR="$DEST" bash "$HERE/offsite-pull.sh"; }

echo "## 1. first pull"
pull | tee /tmp/p1.txt
[ "$(ls "$DEST"/dumps/*.sql.gz | wc -l)" = 2 ] || fail "expected 2 dumps"
ls "$DEST"/dumps | grep -q 2026-12-17 && fail "oldest dump should not be pulled"
grep -q 'sha256_bad=0' /tmp/p1.txt || fail "sha256"
echo "PASS: newest 2 dumps + binlogs, sha256 verified"

echo "## 2. second pull: nothing to download"
pull | tee /tmp/p2.txt
grep -q 'downloaded=0 ' /tmp/p2.txt || fail "downloaded again"
echo "PASS"

echo "## 3. corrupt a local dump: detected and fetched again"
f=$(ls "$DEST"/dumps/*.sql.gz | head -n 1)
printf 'x' >>"$f"
pull | tee /tmp/p3.txt
grep -q 'downloaded=1 ' /tmp/p3.txt || fail "corrupt file not fetched again"
echo "PASS"

echo "## 4. a new dump: the oldest local dump and its binlogs are pruned"
dump_as 2026-12-20-0030
pull | tee /tmp/p4.txt
ls "$DEST"/dumps | grep -q 2026-12-18 && fail "2026-12-18 should be pruned"
[ "$(ls "$DEST"/dumps/*.sql.gz | wc -l)" = 2 ] || fail "expected 2 dumps"
grep -qE 'pruned=[1-9]' /tmp/p4.txt || fail "nothing pruned"
echo "PASS"

echo "## 5. the export script refuses a path outside its patterns"
if docker exec "$C" /usr/local/bin/souqly-offsite-export.sh tar ../etc/shadow >/dev/null 2>/tmp/p5.txt; then fail "not refused"; fi
cat /tmp/p5.txt
echo "PASS"
echo "ALL PASS"
