"""Generate the X1 shard 1 SQL files with fresh random passwords (git-ignored *.local.*, never printed).

  python ops/shard1/make-sql.py [--user-host localhost] [--out DIR] [--reuse]

  --reuse  keep the passwords of an earlier run (read from shard1.local.env and the exporter cnf in --out), so .env
           files already filled in stay valid; without it every password is new.

  shard1-users.local.sql  on SHARD 1 (port 3308, root over its socket): root -> auth_socket; souqly_app, souqly_dba,
                          souqly_mover, souqly_monitor, all REQUIRE SSL (docs/sharding.md §3.3)
  shard0-mover.local.sql  on SHARD 0 (production, sudo mysql): souqly_mover only (the move tool reads the source)
  shard1.local.env        KEY=value lines to copy into backend/.env and the laptop's db .env by hand
                          (DB_SHARD1_PASSWORD, MOVER_PASSWORD, SHARD1_DBA_PASSWORD), then shred it
  mysqld-exporter-shard1.local.cnf  for ops/monitoring (port 13308)

Every file: run it, then `shred -u` it. Rollback is written at the top of each SQL file.
The SQL is idempotent (CREATE USER IF NOT EXISTS, then ALTER USER sets password/SSL/limits; GRANT repeats harmlessly),
so a failed run can simply be run again.
"""
import argparse, secrets, string
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--user-host", default="localhost")
ap.add_argument("--out", default=str(Path(__file__).parent))
ap.add_argument("--reuse", action="store_true")
a = ap.parse_args()
pw = lambda: "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(32))
h = a.user_host
out = Path(a.out)
if a.reuse:
    kv = lambda f: dict(l.split("=", 1) for l in (out / f).read_text(encoding="utf-8").splitlines() if "=" in l and not l.startswith(("#", "[")))
    env, exp = kv("shard1.local.env"), kv("mysqld-exporter-shard1.local.cnf")
    app, mover, dba, mon = env["DB_SHARD1_PASSWORD"], env["MOVER_PASSWORD"], env["SHARD1_DBA_PASSWORD"], exp["password"]
    assert all(len(x) == 32 and x.isalnum() for x in (app, mover, dba, mon)), "earlier passwords not found intact"
else:
    app, dba, mover, mon = pw(), pw(), pw(), pw()
w = lambda name, text: (out / name).write_text(text, encoding="utf-8", newline="\n")

w("shard1-users.local.sql", f"""-- X1, on SHARD 1 (sudo mysql --socket=/run/mysqld-shard1/mysqld.sock). GENERATED, git-ignored. shred -u after use.
-- Rollback: DROP USER 'souqly_app'@'{h}', 'souqly_dba'@'{h}', 'souqly_mover'@'{h}', 'souqly_monitor'@'{h}';
ALTER USER 'root'@'localhost' IDENTIFIED WITH auth_socket;
CREATE DATABASE IF NOT EXISTS shopdb_full CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'souqly_app'@'{h}' IDENTIFIED BY '{app}' REQUIRE SSL;
ALTER USER 'souqly_app'@'{h}' IDENTIFIED BY '{app}' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE ON shopdb_full.* TO 'souqly_app'@'{h}';
CREATE USER IF NOT EXISTS 'souqly_mover'@'{h}' IDENTIFIED BY '{mover}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 4;
ALTER USER 'souqly_mover'@'{h}' IDENTIFIED BY '{mover}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 4;
GRANT SELECT, INSERT, UPDATE, DELETE ON shopdb_full.* TO 'souqly_mover'@'{h}';
CREATE USER IF NOT EXISTS 'souqly_dba'@'{h}' IDENTIFIED BY '{dba}' REQUIRE SSL;
ALTER USER 'souqly_dba'@'{h}' IDENTIFIED BY '{dba}' REQUIRE SSL;
GRANT ALL PRIVILEGES ON shopdb_full.* TO 'souqly_dba'@'{h}';
GRANT SELECT ON performance_schema.* TO 'souqly_dba'@'{h}';
GRANT UPDATE ON performance_schema.setup_consumers TO 'souqly_dba'@'{h}';
GRANT PROCESS, REPLICATION CLIENT ON *.* TO 'souqly_dba'@'{h}';
CREATE USER IF NOT EXISTS 'souqly_monitor'@'{h}' IDENTIFIED BY '{mon}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 3;
ALTER USER 'souqly_monitor'@'{h}' IDENTIFIED BY '{mon}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 3;
GRANT PROCESS, REPLICATION CLIENT ON *.* TO 'souqly_monitor'@'{h}';
GRANT SELECT ON performance_schema.* TO 'souqly_monitor'@'{h}';
SHOW GRANTS FOR 'souqly_app'@'{h}';
SHOW GRANTS FOR 'souqly_mover'@'{h}';
SHOW GRANTS FOR 'souqly_dba'@'{h}';
SHOW GRANTS FOR 'souqly_monitor'@'{h}';
""")
w("shard0-mover.local.sql", f"""-- X1, on SHARD 0 (production, sudo mysql). GENERATED, git-ignored. shred -u after use.
-- The move tool reads the store's rows here and sets the fence; it never deletes (docs/sharding.md §4).
-- Rollback: DROP USER 'souqly_mover'@'{h}';
-- Run AFTER migrations 020 and 021: the table-level grants need shard_map and store_shard_state to exist.
CREATE USER IF NOT EXISTS 'souqly_mover'@'{h}' IDENTIFIED BY '{mover}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 4;
ALTER USER 'souqly_mover'@'{h}' IDENTIFIED BY '{mover}' REQUIRE SSL WITH MAX_USER_CONNECTIONS 4;
GRANT SELECT ON shopdb_full.* TO 'souqly_mover'@'{h}';
GRANT INSERT, UPDATE ON shopdb_full.store_shard_state TO 'souqly_mover'@'{h}';
GRANT UPDATE ON shopdb_full.shard_map TO 'souqly_mover'@'{h}';
SHOW GRANTS FOR 'souqly_mover'@'{h}';
""")
w("shard1.local.env", f"""# X1 secrets: copy each line into the .env named, then shred -u this file. GENERATED, git-ignored.
# backend/.env
DB_SHARD1_PASSWORD={app}
# laptop db .env (move tool and shard 1 measurements)
MOVER_PASSWORD={mover}
SHARD1_DBA_PASSWORD={dba}
""")
w("mysqld-exporter-shard1.local.cnf", f"""[client]
user=souqly_monitor
password={mon}
host=host.docker.internal
port=13308
tls=skip-verify
""")  # mysqld_exporter (Go driver) reads tls=, not ssl-mode=; shard 1 requires TLS for this user

print(f"wrote 4 files in {out} ({'earlier' if a.reuse else 'new'} passwords, not printed)")
