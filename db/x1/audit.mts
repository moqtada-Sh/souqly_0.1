// X1 audit (docs/sharding.md §1, §4 "which stores"). READ-ONLY, as souqly_dba over TLS through the tunnel.
//   (from backend/) npx tsx ../db/x1/audit.mts
// 1. information_schema: id columns and their types, foreign keys, table sizes (no table data).
// 2. The six cross-store checks: each statement is EXPLAINed first; it runs only if the plan is one scan plus
//    primary-key lookups (STRAIGHT_JOIN fixes the scanned table where the optimizer would pick a secondary lookup). Run one after another, never in parallel, each capped by
//    MAX_EXECUTION_TIME. Any non-zero count is a stop condition.
// 3. Candidate real store for the move: the smallest stores by orders (index-only count), then per-candidate counts
//    through the store_id indexes (EXPLAINed first as well).
// Refuses to start between 00:15 and 01:00 UTC (nightly backup). Writes evidence/x1/audit_<stamp>.md.
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

const ROOT = path.resolve(import.meta.dirname, "../..");
const now = new Date();
const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
if (mins >= 15 && mins < 60) { console.error("00:15-01:00 UTC is the nightly backup window: not starting"); process.exit(2); }

const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const c = await mysql.createConnection({
  host: "127.0.0.1", port: Number(env.DB_PORT || 13306), user: env.DBA_USER, password: env.DBA_PASSWORD,
  database: env.DB_NAME || "shopdb_full", dateStrings: true, supportBigNumbers: true, bigNumberStrings: true,
  ssl: { rejectUnauthorized: false },
});
type Row = Record<string, unknown>;
const q = async (sql: string, p: unknown[] = []) => (await c.query(sql, p))[0] as Row[];
const out: string[] = [];
const log = (s = "") => { out.push(s); console.log(s); };
const stamp = now.toISOString().replace(/\..*/, "").replace(/:/g, "-");
const CAP_MS = 600_000;
const EXPLAIN_ONLY = process.argv.includes("--explain-only");

log(`# X1 audit · ${now.toISOString()}`);
log("");
log("Read-only (information_schema, EXPLAIN, COUNT). souqly_dba over TLS through the tunnel. Script: db/x1/audit.mts.");

// ---------- 1. information_schema ----------
const ids = await q(`SELECT table_name AS t, column_name AS c, column_type AS type, extra AS x
  FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name <> 'events_old'
   AND (column_name IN ('id','store_id','tenant_id','customer_id','order_id','product_id','user_id') OR extra LIKE '%auto_increment%')
  ORDER BY table_name, ordinal_position`);
log("\n## 1. Id columns\n\n| table | column | type | extra | BIGINT |\n|---|---|---|---|---|");
const notBig: string[] = [];
for (const r of ids) {
  const big = /^bigint/i.test(String(r.type));
  if (!big) notBig.push(`${r.t}.${r.c} ${r.type}`);
  log(`| ${r.t} | ${r.c} | ${r.type} | ${r.x || ""} | ${big ? "yes" : "**no**"} |`);
}
const cols = new Set(ids.map((r) => `${r.t}.${r.c}`));
const fks = await q(`SELECT table_name AS t, constraint_name AS n, column_name AS c, referenced_table_name AS rt,
  referenced_column_name AS rc FROM information_schema.key_column_usage
  WHERE table_schema = DATABASE() AND referenced_table_name IS NOT NULL ORDER BY table_name, constraint_name`);
log("\n## Foreign keys\n\n| table | constraint | column | references |\n|---|---|---|---|");
for (const r of fks) log(`| ${r.t} | ${r.n} | ${r.c} | ${r.rt}.${r.rc} |`);
const sizes = await q(`SELECT table_name AS t, table_rows AS r, ROUND((data_length + index_length) / 1048576) AS mb,
  auto_increment AS ai FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY mb DESC`);
log("\n## Table sizes (estimates from information_schema)\n\n| table | rows (est.) | MB | auto_increment |\n|---|---|---|---|");
for (const r of sizes) log(`| ${r.t} | ${r.r} | ${r.mb} | ${r.ai ?? ""} |`);

// ---------- EXPLAIN gate ----------
// The plan names tables by alias, so every scan counts except the derived table `x` and temporary tables.
function scansOf(plan: string): string[] {
  return plan.split("\n").map((l) => l.match(/(?:Table scan|Index scan|Covering index scan) on (\S+)/)?.[1])
    .filter((t): t is string => !!t && t !== "x" && !t.startsWith("<"));
}
// strict (the six checks): one scan plus primary-key lookups. Per-store counts are not strict: they start from a
// store_id range of one small store, so a secondary lookup there touches only that store's rows.
async function explained(label: string, sql: string, args: unknown[] = [], strict = true): Promise<Row[] | undefined> {
  const [p] = await q(`EXPLAIN FORMAT=TREE ${sql}`, args);
  const plan = String(p!.EXPLAIN);
  const scans = scansOf(plan);
  log(`\n### ${label}\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nPlan:\n\`\`\`\n${plan}\n\`\`\``);
  const lookups = plan.split("\n").filter((l) => /Index lookup on/.test(l) && !/Single-row index lookup on \S+ using PRIMARY/.test(l));
  if (strict && lookups.length) { log(`**Not run:** the plan has a non-primary-key lookup (${lookups.map((l) => l.trim().split("  ")[0]).join("; ")}).`); return undefined; }
  // users has ~250 rows: a scan of it is not a big-table scan.
  if (strict ? scans.length > 1 : scans.filter((t) => t !== "users").length > 0) { log(`**Not run:** the plan scans ${scans.join(" and ")} (more than one big table).`); return undefined; }
  if (EXPLAIN_ONLY) { log(`(explain only: would run; scans ${scans.join(", ") || "none"})`); return undefined; }
  const t0 = performance.now();
  try {
    const rows = await q(sql.replace(/^SELECT /, `SELECT /*+ MAX_EXECUTION_TIME(${CAP_MS}) */ `), args);
    log(`Ran in ${((performance.now() - t0) / 1000).toFixed(1)} s (one round trip included).`);
    return rows;
  } catch (e) {
    log(`**Stopped:** ${(e as Error).message} after ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    return undefined;
  }
}

// ---------- 2. the six checks ----------
log("\n## 2. Cross-store checks (each must be 0)");
const checks: [string, string, string[]][] = [
  ["orders whose store differs from their customer's store",
    "SELECT COUNT(*) AS n FROM orders o STRAIGHT_JOIN customers c ON c.id = o.customer_id WHERE c.store_id <> o.store_id",
    ["orders.customer_id", "orders.store_id", "customers.store_id"]],
  ["customers with orders in more than one store",
    "SELECT COUNT(*) AS n FROM (SELECT customer_id FROM orders GROUP BY customer_id HAVING COUNT(DISTINCT store_id) > 1) x",
    ["orders.customer_id", "orders.store_id"]],
  ["logins whose store differs from their customer's store",
    "SELECT COUNT(*) AS n FROM users u JOIN customers c ON c.id = u.customer_id WHERE u.store_id <> c.store_id",
    ["users.customer_id", "users.store_id", "customers.store_id"]],
  // payments and order_items have no store_id (they reach the store through order_id); what can disagree is their
  // tenant_id and, for an item, the store of its product (fk_items_product must stay on one shard).
  ["payments whose tenant differs from their order's tenant",
    "SELECT COUNT(*) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.tenant_id <> o.tenant_id",
    ["payments.order_id", "payments.tenant_id", "orders.tenant_id"]],
  ["order items whose product is in another store, or whose tenant differs from their order's",
    "SELECT COUNT(*) AS n FROM order_items i STRAIGHT_JOIN orders o ON o.id = i.order_id STRAIGHT_JOIN products p ON p.id = i.product_id WHERE p.store_id <> o.store_id OR i.tenant_id <> o.tenant_id",
    ["order_items.order_id", "order_items.product_id", "order_items.tenant_id", "products.store_id", "orders.store_id"]],
  ["events whose store differs from their customer's store",
    "SELECT COUNT(*) AS n FROM events e JOIN customers c ON c.id = e.customer_id WHERE e.store_id <> c.store_id",
    ["events.customer_id", "events.store_id", "customers.store_id"]],
];
const results: string[] = [];
for (const [label, sql, need] of checks) {
  const missing = need.filter((n) => !cols.has(n));
  if (missing.length) { log(`\n### ${label}\n\n**Not run:** column(s) ${missing.join(", ")} do not exist.`); results.push(`${label}: not run (no ${missing.join(", ")})`); continue; }
  const rows = await explained(label, sql);
  const n = rows ? String(rows[0]!.n) : "not run";
  log(rows ? `**Result: ${n}**` : "");
  results.push(`${label}: ${n}`);
}

// ---------- 3. candidate real store ----------
log("\n## 3. Candidate real store (smallest by orders, demo store excluded)");
const small = await explained("orders per store, 8 smallest (index-only)",
  "SELECT store_id, COUNT(*) AS orders FROM orders WHERE store_id <> 201 GROUP BY store_id ORDER BY orders LIMIT 8");
const cand: Row[] = [];
for (const s of small ?? []) {
  const id = Number(s.store_id);
  const one = async (label: string, sql: string) => {
    const r = await explained(`store ${id}: ${label}`, sql, [id], false);
    return r ? String(r[0]!.n) : "not run";
  };
  cand.push({
    store: id, orders: s.orders,
    customers: await one("customers", "SELECT COUNT(*) AS n FROM customers WHERE store_id = ?"),
    products: await one("products", "SELECT COUNT(*) AS n FROM products WHERE store_id = ?"),
    items: await one("order items (through its orders)", "SELECT COUNT(*) AS n FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.store_id = ?"),
    payments: await one("payments (through its orders)", "SELECT COUNT(*) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.store_id = ?"),
    events: await one("events", "SELECT COUNT(*) AS n FROM events WHERE store_id = ?"),
    users: await one("users", "SELECT COUNT(*) AS n FROM users WHERE store_id = ?"),
  });
}
const meta = await q("SELECT s.id, s.slug, s.currency, s.tenant_id FROM stores s WHERE s.id IN (?)", [cand.map((x) => x.store).concat([0])]);
log("\n| store | slug | currency | orders | customers | products | items | payments | events | users |\n|---|---|---|---|---|---|---|---|---|---|");
for (const x of cand) {
  const m = meta.find((r) => Number(r.id) === x.store);
  log(`| ${x.store} | ${m?.slug ?? ""} | ${m?.currency ?? ""} | ${x.orders} | ${x.customers} | ${x.products} | ${x.items} | ${x.payments} | ${x.events} | ${x.users} |`);
}

log("\n## Summary\n");
log(`- id columns not BIGINT: ${notBig.length ? notBig.join(", ") : "none"}`);
for (const r of results) log(`- ${r}`);
await c.end();
if (EXPLAIN_ONLY) process.exit(0);
fs.mkdirSync(path.join(ROOT, "evidence/x1"), { recursive: true });
const file = path.join(ROOT, `evidence/x1/audit_${stamp}.md`);
fs.writeFileSync(file, out.join("\n") + "\n");
console.log(`\nevidence: ${path.relative(ROOT, file)}`);
