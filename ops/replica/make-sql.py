"""Generate the X2 SQL files with fresh random passwords (git-ignored *.local.sql, never printed).

  python ops/replica/make-sql.py                      server: source 127.0.0.1:3306, users @'localhost'
  python ops/replica/make-sql.py --source-host src --user-host % --out DIR    (local rehearsal)

  x2-users.local.sql   on the SOURCE  (R3): souqly_repl (REPLICATION SLAVE, REQUIRE SSL), souqly_clone (BACKUP_ADMIN),
                                            the clone plugin
  x2-clone.local.sql   on the REPLICA (R5): clone plugin, donor list, CLONE INSTANCE ... REQUIRE SSL
  x2-source.local.sql  on the REPLICA (R6): CHANGE REPLICATION SOURCE ... SOURCE_AUTO_POSITION=1, SOURCE_SSL=1; START
"""
import argparse, secrets, string
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--source-host", default="127.0.0.1")
ap.add_argument("--source-port", default="3306")
ap.add_argument("--user-host", default="localhost")
ap.add_argument("--out", default=str(Path(__file__).parent))
a = ap.parse_args()
# 32 characters: CHANGE REPLICATION SOURCE refuses a longer SOURCE_PASSWORD (ERROR 3056, found in the rehearsal)
pw = lambda: "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(32))
repl, clone = pw(), pw()
out = Path(a.out)
(out / "x2-users.local.sql").write_text(f"""-- X2, on the SOURCE (production mysqld). GENERATED, git-ignored. sudo mysql < file && shred -u file
-- Rollback: DROP USER 'souqly_repl'@'{a.user_host}', 'souqly_clone'@'{a.user_host}'; UNINSTALL PLUGIN clone;
CREATE USER 'souqly_repl'@'{a.user_host}' IDENTIFIED BY '{repl}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 2;
GRANT REPLICATION SLAVE ON *.* TO 'souqly_repl'@'{a.user_host}';
CREATE USER 'souqly_clone'@'{a.user_host}' IDENTIFIED BY '{clone}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 2;
GRANT BACKUP_ADMIN ON *.* TO 'souqly_clone'@'{a.user_host}';
INSTALL PLUGIN clone SONAME 'mysql_clone.so';
SHOW GRANTS FOR 'souqly_repl'@'{a.user_host}';
SHOW GRANTS FOR 'souqly_clone'@'{a.user_host}';
""", encoding="utf-8", newline="\n")
(out / "x2-clone.local.sql").write_text(f"""-- X2, on the REPLICA (port 3307, as root over its socket). GENERATED, git-ignored.
-- Replaces the replica's (empty) data directory with a consistent physical copy of the source; the replica then
-- restarts by itself (exit 16, systemd starts it again). Rollback: stop the replica, delete its datadir.
-- the empty replica starts with super_read_only=ON (replica-tuning.cnf); the plugin install and the clone write to it,
-- so it is lifted for these statements only. After the clone the replica restarts and the cnf turns it back on.
SET GLOBAL super_read_only = OFF;
SET GLOBAL read_only = OFF;
INSTALL PLUGIN clone SONAME 'mysql_clone.so';
SET GLOBAL clone_valid_donor_list = '{a.source_host}:{a.source_port}';
CLONE INSTANCE FROM 'souqly_clone'@'{a.source_host}':{a.source_port} IDENTIFIED BY '{clone}' REQUIRE SSL;
""", encoding="utf-8", newline="\n")
(out / "x2-source.local.sql").write_text(f"""-- X2, on the REPLICA after the clone. GENERATED, git-ignored. Rollback: STOP REPLICA; RESET REPLICA ALL;
CHANGE REPLICATION SOURCE TO
  SOURCE_HOST = '{a.source_host}', SOURCE_PORT = {a.source_port},
  SOURCE_USER = 'souqly_repl', SOURCE_PASSWORD = '{repl}',
  SOURCE_AUTO_POSITION = 1, SOURCE_SSL = 1, GET_SOURCE_PUBLIC_KEY = 0;
START REPLICA;
""", encoding="utf-8", newline="\n")
print(f"wrote 3 files in {out} (passwords not printed)")
