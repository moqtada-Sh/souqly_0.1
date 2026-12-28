// X1 rehearsal: two local MySQL 8.4 containers standing in for shard 0 and shard 1 (docs/sharding.md §11 step 8).
//   (from backend/) npx tsx ../db/x1/rehearsal/setup.mts          create (or re-create) both containers and seed them
//   (from backend/) npx tsx ../db/x1/rehearsal/setup.mts --down   remove both containers
// Shard 0 (souqly-x1-s0, 127.0.0.1:33306): db/schema/souqly_final_schema.sql + migrations 020/021, with tenants,
// stores and the rows of stores 201 and 200 copied READ-ONLY from the course server (souqly_dba, scoped by store).
// Shard 1 (souqly-x1-s1, 127.0.0.1:33307): db/x1/shard1_schema.sql + reference copies of tenants/stores.
// Users on both: souqly_app and souqly_mover with the passwords of backend/.env and db/.env (read, never printed).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import mysql from "mysql2/promise";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const STORES = [201, 200];
const C = [
  { name: "souqly-x1-s0", port: 33306, sid: 10 },
  { name: "souqly-x1-s1", port: 33307, sid: 11 },
];
const readEnv = (f: string) => Object.fromEntries(fs.readFileSync(path.join(ROOT, f), "utf8").split(/\r?\n/)
  .filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const be = readEnv("backend/.env"), db = readEnv("db/.env");
const docker = (...a: string[]) => execFileSync("docker", a, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
const sql = (container: string, file: string) =>
  execFileSync("docker", ["exec", "-i", container, "mysql", "-uroot", "shopdb_full"], { input: fs.readFileSync(file), stdio: ["pipe", "pipe", "inherit"] });

for (const c of C) { try { docker("rm", "-f", c.name); } catch { /* not there */ } }
if (process.argv.includes("--down")) { console.log("removed"); process.exit(0); }

for (const c of C) {
  docker("run", "-d", "--name", c.name, "-p", `127.0.0.1:${c.port}:3306`, "-e", "MYSQL_ALLOW_EMPTY_PASSWORD=yes",
    "-e", "MYSQL_ROOT_HOST=%", "-e", "MYSQL_DATABASE=shopdb_full", "mysql:8.4", `--server-id=${c.sid}`,
    "--gtid-mode=ON", "--enforce-gtid-consistency=ON");
}
const ready = async (port: number) => {
  for (let i = 0; i < 90; i++) {
    try { const k = await mysql.createConnection({ host: "127.0.0.1", port, user: "root", database: "shopdb_full" }); await k.end(); return; }
    catch { await new Promise((r) => setTimeout(r, 2000)); }
  }
  throw new Error(`container on ${port} not ready`);
};
await ready(33306); await ready(33307);
await new Promise((r) => setTimeout(r, 3000)); // the entrypoint restarts mysqld once after init
await ready(33306); await ready(33307);
console.log("containers up");

sql(C[0]!.name, path.join(ROOT, "db/schema/souqly_final_schema.sql"));
sql(C[1]!.name, path.join(ROOT, "db/x1/shard1_schema.sql"));
console.log("schemas loaded (shard 0: final schema; shard 1: shard1_schema.sql)");

const root = (port: number) => mysql.createConnection({ host: "127.0.0.1", port, user: "root", database: "shopdb_full", supportBigNumbers: true, bigNumberStrings: true, dateStrings: true });
const s0 = await root(33306), s1 = await root(33307);
for (const [k, app] of [[s0, be.DB_PASSWORD], [s1, be.DB_SHARD1_PASSWORD]] as const) {
  await k.query("CREATE USER 'souqly_app'@'%' IDENTIFIED BY ?", [app]);
  await k.query("GRANT SELECT, INSERT, UPDATE, DELETE ON shopdb_full.* TO 'souqly_app'@'%'");
  await k.query("CREATE USER 'souqly_mover'@'%' IDENTIFIED BY ? REQUIRE SSL", [db.MOVER_PASSWORD]);
}
// the mover gets the grants of the server: shard 0 read + fence/directory, shard 1 data writes
await s0.query("GRANT SELECT ON shopdb_full.* TO 'souqly_mover'@'%'");
await s1.query("GRANT SELECT, INSERT, UPDATE, DELETE ON shopdb_full.* TO 'souqly_mover'@'%'");

// ---- seed from the course server, read-only, scoped by store ----
const prod = await mysql.createConnection({ host: "127.0.0.1", port: Number(db.DB_PORT || 13306), user: db.DBA_USER, password: db.DBA_PASSWORD, database: "shopdb_full", supportBigNumbers: true, bigNumberStrings: true, dateStrings: true, ssl: { rejectUnauthorized: false },
  typeCast: (f: any, next: () => unknown) => (f.type === "JSON" ? f.string("utf8") : next()) });
const copy = async (table: string, where: string, args: unknown[], to = [s0]) => {
  const [rows] = (await prod.query(`SELECT * FROM \`${table}\` WHERE ${where}`, args)) as [Record<string, unknown>[], unknown];
  for (let i = 0; i < rows.length; i += 2000) {
    const part = rows.slice(i, i + 2000); const cols = Object.keys(part[0]!);
    for (const k of to) await k.query(`INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(",")}) VALUES ?`, [part.map((r) => cols.map((c) => r[c]))]);
  }
  return rows.length;
};
const n: string[] = [];
n.push(`tenants ${await copy("tenants", "1 = 1", [], [s0, s1])}`);
n.push(`stores ${await copy("stores", "1 = 1", [], [s0, s1])}`);
const ORD = "order_id IN (SELECT id FROM orders WHERE store_id IN (?))";
for (const [t, w] of [["customers", "store_id IN (?)"], ["users", "store_id IN (?)"], ["products", "store_id IN (?)"],
  ["store_order_seq", "store_id IN (?)"], ["orders", "store_id IN (?)"], ["order_items", ORD], ["payments", ORD],
  ["events", "store_id IN (?)"], ["idempotency_keys", "store_id IN (?)"]] as const) {
  n.push(`${t} ${await copy(t, w, [STORES])}`);
}
console.log(`seeded shard 0 from the server (stores ${STORES.join(", ")}): ${n.join(", ")}`);
await prod.end();

// ---- migrations 020/021 on shard 0 (the directory and the fence; every store active on shard 0) ----
for (const f of ["020_shard_directory.sql", "021_store_shard_state.sql"]) sql(C[0]!.name, path.join(ROOT, "db/schema/migrations", f));
// the server's grants of the mover on shard 0 (ops/shard1/make-sql.py, shard0-mover.local.sql), now that the tables exist
await s0.query("GRANT INSERT, UPDATE ON shopdb_full.store_shard_state TO 'souqly_mover'@'%'");
await s0.query("GRANT UPDATE ON shopdb_full.shard_map TO 'souqly_mover'@'%'");
const [[m]] = (await s0.query("SELECT (SELECT COUNT(*) FROM shard_map) AS map, (SELECT COUNT(*) FROM store_shard_state WHERE state = 'active') AS fence")) as any;
console.log(`shard 0: shard_map ${m.map} rows, fence ${m.fence} active; shard 1: empty tenant tables`);
await s0.end(); await s1.end();
console.log("ready: API with DB_PORT=33306 DB_REPLICA_PORT=33306 DB_SHARD1_PORT=33307; move-store with --port0 33306 --port1 33307");
