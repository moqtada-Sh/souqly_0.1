// S: export the final schema and the ERD from the live database. READ-ONLY: SHOW CREATE TABLE and information_schema
// only (no table data is read), as souqly_dba over TLS through the tunnel.
//
//   (from backend/) npx tsx ../db/s/export-schema.mts            writes the three files below
//   (from backend/) npx tsx ../db/s/export-schema.mts --render   also docs/erd/erd.svg + erd.png (mermaid-cli via npx;
//                                                                 downloads @mermaid-js/mermaid-cli on first use)
//
// Outputs
//   db/schema/souqly_final_schema.sql  every table of shopdb_full except events_old, in foreign-key order, so it runs
//                                      on an EMPTY database with foreign-key checks ON (no counters, no rows); the
//                                      events partitioning and the T02 indexes as they are on the server, each index
//                                      commented with the migration that created it
//   docs/erd.md                        Mermaid erDiagram + notes (our tables vs the original ones, FK changes 012-014)
//   docs/erd/erd.mmd                   the diagram alone (input of the renderer)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import mysql from "mysql2/promise";

const ROOT = path.resolve(import.meta.dirname, "../..");
const EXCLUDE = new Set(["events_old"]);
// Tables Souqly added to the course data set (migration that created them). events is original data, rebuilt
// partitioned by 015-017. X1 tables appear here once migrations 020/021 have run.
const OURS: Record<string, string> = {
  schema_migrations: "000", users: "001", store_order_seq: "002", idempotency_keys: "003",
  shards: "020 (X1)", shard_map: "020 (X1)", store_shard_state: "021 (X1)",
};

type Row = Record<string, unknown>;
interface Snapshot { meta: Row; tables: Row[]; columns: Row[]; fks: Row[]; creates: [string, string][] }
const fromJson = process.argv.includes("--from-json") ? process.argv[process.argv.indexOf("--from-json") + 1] : undefined;
const outDir = process.argv.includes("--out") ? path.resolve(process.argv[process.argv.indexOf("--out") + 1]!) : ROOT;

async function readServer(): Promise<Snapshot> {
  const env = Object.fromEntries(
    fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
  const c = await mysql.createConnection({
    host: "127.0.0.1", port: Number(env.DB_PORT || 13306), user: env.DBA_USER, password: env.DBA_PASSWORD,
    database: env.DB_NAME || "shopdb_full", dateStrings: true, ssl: { rejectUnauthorized: false },
  });
  const q = async (sql: string, p: unknown[] = []) => (await c.query(sql, p))[0] as Row[];
  const [meta] = await q("SELECT DATABASE() AS db, @@version AS v, UTC_TIMESTAMP() AS t");
  const tables = await q(`SELECT table_name AS t, table_type AS k FROM information_schema.tables
     WHERE table_schema = DATABASE() ORDER BY table_name`);
  const columns = await q(`SELECT table_name AS t, column_name AS c, data_type AS dt, column_type AS ct, is_nullable AS n,
     column_key AS k FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position`);
  const fks = await q(`SELECT k.constraint_name AS name, k.table_name AS child, k.column_name AS col,
     k.referenced_table_name AS parent, k.referenced_column_name AS pcol
     FROM information_schema.key_column_usage k
     WHERE k.table_schema = DATABASE() AND k.referenced_table_name IS NOT NULL
     ORDER BY k.table_name, k.constraint_name, k.ordinal_position`);
  const creates: [string, string][] = [];
  for (const r of tables) {
    if (r.k !== "BASE TABLE" || EXCLUDE.has(String(r.t))) continue;
    const [sc] = await q(`SHOW CREATE TABLE \`${String(r.t)}\``);
    creates.push([String(r.t), String(sc!["Create Table"])]);
  }
  await c.end();
  return { meta: meta!, tables, columns, fks, creates };
}

// ---------- read (information_schema + SHOW CREATE TABLE only), or a saved snapshot (--from-json, tests) ----------
const snap: Snapshot = fromJson ? JSON.parse(fs.readFileSync(fromJson, "utf8")) : await readServer();
const { meta, columns, fks } = snap;
const tables = snap.tables.filter((r) => !EXCLUDE.has(String(r.t)));
const views = tables.filter((r) => r.k !== "BASE TABLE").map((r) => String(r.t));
if (views.length) console.warn(`not exported (not base tables): ${views.join(", ")}`);
const names = tables.filter((r) => r.k === "BASE TABLE").map((r) => String(r.t));
const creates = new Map(snap.creates);

// ---------- index → migration that created it (from the migration files, not the database) ----------
const migDir = path.join(ROOT, "db/schema/migrations");
const migs = fs.readdirSync(migDir).filter((f) => /^\d{3}_.*\.sql$/.test(f) && !f.includes(".down.")).sort();
function createdIn(index: string): string | undefined {
  const re = new RegExp(`(ADD\\s+(UNIQUE\\s+)?(INDEX|KEY)|CREATE\\s+(UNIQUE\\s+)?INDEX|^\\s*(UNIQUE\\s+)?KEY)\\s+\`?${index}\`?\\b`, "im");
  return migs.find((f) => re.test(fs.readFileSync(path.join(migDir, f), "utf8")))?.slice(0, 3);
}

// ---------- order: parents before children; an FK that closes a cycle is added at the end ----------
const parentsOf = new Map(names.map((t) => [t, new Set<string>()]));
for (const f of fks) if (f.parent !== f.child && names.includes(String(f.parent))) parentsOf.get(String(f.child))!.add(String(f.parent));
const order: string[] = [];
const done = new Set<string>();
const visiting = new Set<string>();
const deferred: { table: string; name: string }[] = [];
function visit(t: string) {
  if (done.has(t)) return;
  visiting.add(t);
  for (const p of [...parentsOf.get(t)!].sort()) {
    if (visiting.has(p)) {
      for (const f of fks) if (f.child === t && f.parent === p) deferred.push({ table: t, name: String(f.name) });
    } else visit(p);
  }
  visiting.delete(t);
  done.add(t);
  order.push(t);
}
for (const t of [...names].sort()) visit(t);

// ---------- the SQL file ----------
const out: string[] = [];
out.push(`-- Souqly final schema (${meta!.db}), exported ${String(meta!.t)} UTC from MySQL ${meta!.v}
-- Generated by db/s/export-schema.mts from SHOW CREATE TABLE (read-only). Do not edit by hand: re-run the script.
--
-- Runs on an EMPTY database, foreign-key checks ON: tables are in foreign-key order (parents first).
-- Structure only: no rows, no AUTO_INCREMENT counters (schema_migrations is empty too: the migrations in
-- db/schema/migrations are the history; this file is the result).
-- Not included: events_old (the unpartitioned copy kept until after the submission, T06 decision D4).
-- Usage:  CREATE DATABASE souqly_empty CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
--         mysql souqly_empty < db/schema/souqly_final_schema.sql
--
-- Tables (${order.length}): ${order.join(", ")}
SET NAMES utf8mb4;
`);
for (const t of order) {
  let ddl = creates.get(t)!.replace(/ AUTO_INCREMENT=\d+/, "");
  const defer = deferred.filter((d) => d.table === t).map((d) => d.name);
  for (const name of defer) ddl = ddl.replace(new RegExp(`,\\n\\s*CONSTRAINT \`${name}\` FOREIGN KEY[^\\n]*`), "");
  const origin = OURS[t] ? `added by Souqly, migration ${OURS[t]}` : t === "events"
    ? "original data set, rebuilt partitioned by month (migrations 015-018, T06)" : "original data set";
  const idx = [...ddl.matchAll(/^\s+(?:UNIQUE |FULLTEXT )?KEY `([^`]+)`/gm)].map((m) => {
    const mig = createdIn(m[1]!);
    const rebuilt = t === "events" && mig ? ", re-created on the partitioned table by 016" : "";
    // An index of a table we added comes from that table's migration when no other migration names it.
    return `--   ${m[1]}: ${mig ? `migration ${mig}${rebuilt}` : OURS[t] ? `migration ${OURS[t]}` : "original"}`;
  });
  out.push(`\n-- ----------------------------------------------------------------------------\n-- ${t}: ${origin}`);
  if (idx.length) out.push(`-- secondary indexes:\n${idx.join("\n")}`);
  if (defer.length) out.push(`-- (FK ${defer.join(", ")} closes a cycle: added at the end of the file)`);
  out.push(`${ddl};`);
}
if (deferred.length) {
  out.push("\n-- foreign keys that close a cycle, added once every table exists");
  for (const d of deferred) {
    const m = creates.get(d.table)!.match(new RegExp(`CONSTRAINT \`${d.name}\` FOREIGN KEY[^\\n]*`));
    out.push(`ALTER TABLE \`${d.table}\` ADD ${m![0].replace(/,$/, "")};`);
  }
}
fs.mkdirSync(path.join(outDir, "db/schema"), { recursive: true });
fs.writeFileSync(path.join(outDir, "db/schema/souqly_final_schema.sql"), out.join("\n") + "\n");

// ---------- the ERD ----------
const tok = (s: string) => s.replace(/[^A-Za-z0-9_]/g, "_");
const fkCols = new Set(fks.map((f) => `${f.child}.${f.col}`));
const lines: string[] = ["erDiagram"];
for (const t of order) {
  lines.push(`  ${tok(t)} {`);
  for (const col of columns.filter((x) => x.t === t)) {
    const keys = [col.k === "PRI" ? "PK" : "", fkCols.has(`${t}.${col.c}`) ? "FK" : ""].filter(Boolean).join(",");
    lines.push(`    ${tok(String(col.dt))} ${tok(String(col.c))}${keys ? ` ${keys}` : ""}`);
  }
  lines.push("  }");
}
const seen = new Set<string>();
for (const f of fks) {
  const key = `${f.name}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const nullable = columns.find((x) => x.t === f.child && x.c === f.col)?.n === "YES";
  lines.push(`  ${tok(String(f.parent))} ${nullable ? "|o" : "||"}--o{ ${tok(String(f.child))} : "${f.name}"`);
}
// relations by column name with no FK constraint (dashed): the reader sees which links the database does not enforce
const target: Record<string, string> = { tenant_id: "tenants", store_id: "stores", customer_id: "customers",
  product_id: "products", order_id: "orders", user_id: "users" };
const logical: string[] = [];
for (const col of columns) {
  const parent = target[String(col.c)];
  if (!parent || !names.includes(parent) || parent === col.t || fkCols.has(`${col.t}.${col.c}`)) continue;
  if (!order.includes(String(col.t))) continue;
  logical.push(`${col.t}.${col.c} → ${parent}`);
  lines.push(`  ${tok(parent)} ||..o{ ${tok(String(col.t))} : "${col.c} (no FK)"`);
}
const mmd = lines.join("\n") + "\n";
fs.mkdirSync(path.join(outDir, "docs/erd"), { recursive: true });
fs.writeFileSync(path.join(outDir, "docs/erd/erd.mmd"), mmd);

const has = (name: string) => fks.some((f) => f.name === name);
const fkNote = (name: string, child: string, col: string, parent: string, mig: string) => has(name)
  ? `- \`${name}\` (${child}.${col} → ${parent}): **the constraint is in place.** Migration ${mig} changed the index behind it, not the constraint (see below).`
  : `- \`${name}\` (${child}.${col} → ${parent}): **no constraint on the server** (drawn dashed). Check migration ${mig} and the T02 evidence.`;
const md = `# Souqly ERD

Generated ${String(meta!.t)} UTC by \`db/s/export-schema.mts\` from information_schema (tables, columns, primary keys,
foreign keys) of \`${meta!.db}\`; \`events_old\` left out. Rendered: \`docs/erd/erd.svg\`, \`docs/erd/erd.png\`.

- Solid line: a FOREIGN KEY constraint (\`||\` required, \`|o\` the column may be NULL).
- Dashed line: the column names another table's id, but the database does not enforce it (no FK).

\`\`\`mermaid
${mmd}\`\`\`

## Our tables and the original ones

| Table | Origin |
|---|---|
${order.map((t) => `| \`${t}\` | ${OURS[t] ? `added by Souqly (migration ${OURS[t]})` : t === "events" ? "original, rebuilt partitioned by month (015-018)" : "original data set"} |`).join("\n")}

- \`users\`: the logins (merchant, customer, platform admin); a customer login points at its \`customers\` row, the admin
  has no store.
- \`store_order_seq\`: one row per store, the gap-free order-number sequence the checkout locks (T04).
- \`idempotency_keys\`: one row per checkout request key, so a repeated request returns the first order (T04).
- \`schema_migrations\`: which migrations ran, with checksums (\`db/schema/migrate.js\`).
- After X1: \`shards\` and \`shard_map\` (directory, global DB) and \`store_shard_state\` (the fence, on every shard).

## Foreign keys and migrations 012-014

${fkNote("fk_orders_store", "orders", "store_id", "stores", "012")}
${fkNote("fk_items_order", "order_items", "order_id", "orders", "013/014")}

- **012** dropped the *index* \`fk_orders_store (store_id)\` that MySQL had created for the FK, and added
  \`idx_orders_store_newest (store_id, created_at)\`. After T02 five indexes start with \`store_id\`, so the FK is still
  backed by an index; the new one also gives the merchant's newest-orders page its \`(created_at, id)\` order.
- **013** dropped the *index* \`fk_items_order (order_id)\`, so the optimizer would use the covering index of 009, which
  also starts with \`order_id\`. It gained nothing measurable (+298 MB), so **014** re-added \`fk_items_order\` and
  dropped the covering index (T02 negative result).
${logical.length ? `\nRelations without a constraint (by column name): ${logical.map((l) => `\`${l}\``).join(", ")}.` : ""}
`;
fs.writeFileSync(path.join(outDir, "docs/erd.md"), md);

console.log(`tables ${order.length}, foreign keys ${seen.size}, cycles deferred ${deferred.length}, links without FK ${logical.length}`);
console.log("wrote db/schema/souqly_final_schema.sql, docs/erd.md, docs/erd/erd.mmd");

if (process.argv.includes("--render")) {
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  for (const ext of ["svg", "png"]) {
    execFileSync(npx, ["-y", "@mermaid-js/mermaid-cli", "-i", "docs/erd/erd.mmd", "-o", `docs/erd/erd.${ext}`,
      ...(ext === "png" ? ["-s", "2", "-b", "white"] : [])], { cwd: outDir, stdio: "inherit", shell: process.platform === "win32" });
  }
  console.log("rendered docs/erd/erd.svg, docs/erd/erd.png");
}
