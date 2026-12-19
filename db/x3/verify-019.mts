// Migration 019 check on the server (demo store 201 only): the column definition, total_row_versions, and that a
// real checkout bumps products.updated_at. snapshot -> 1 checkout -> restoreDemo + assertGapFree (onDemo).
//   (from backend/) npx tsx ../db/x3/verify-019.mts      -> evidence/x3/migration_019_<stamp>.md
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { checkout, closePool, demoContext, logger, onDemo, q, STORE } from "../t05/lib.mts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const dba = await mysql.createConnection({
  host: env.DB_HOST || "127.0.0.1", port: Number(env.DB_PORT || 13306), user: env.DBA_USER, password: env.DBA_PASSWORD,
  database: env.DB_NAME || "shopdb_full", dateStrings: true,
});
const out: string[] = [`# Migration 019 check (${new Date().toISOString().slice(0, 19)} UTC)`, ""];
const [[ct]] = (await dba.query("SHOW CREATE TABLE products")) as unknown as [[Record<string, string>]];
const line = (ct["Create Table"] ?? "").split("\n").find((l) => l.includes("`updated_at`"))?.trim();
out.push("- `SHOW CREATE TABLE products`: `" + line + "`");
const [[rv]] = (await dba.query("SELECT total_row_versions AS v FROM information_schema.innodb_tables WHERE name = 'shopdb_full/products'")) as unknown as [[{ v: number }]];
out.push(`- information_schema.innodb_tables.total_row_versions: **${rv.v}** (was 0 before 019)`);
const [[mig]] = (await dba.query("SELECT version, applied_at FROM schema_migrations WHERE version = '019_products_updated_at'")) as unknown as [[Record<string, string>]];
out.push(`- schema_migrations: ${mig.version} applied ${mig.applied_at} UTC`);

const ctx = await demoContext();
const pid = ctx.products["DEMO-0004"]!;
const read = async () => (await q<{ updated_at: string; stock_qty: number }>("SELECT DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at, stock_qty FROM products WHERE store_id = ? AND id = ?", [STORE, pid]))[0]!;
const { value, restored } = await onDemo(async () => {
  const before = await read();
  await new Promise((r) => setTimeout(r, 1100)); // DATETIME has 1 s resolution
  const s = ctx.shoppers[0]!;
  const r = await checkout({
    t: ctx.t, userId: s.userId, customerId: s.customerId, idemKey: `x3-019-${Date.now()}`,
    request: { shipping: { city: "Hebron", country: "PS" }, payment: { provider: "card" } },
    lines: new Map([[pid, 1]]), device: "desktop", sessionId: "x3verify019".padEnd(32, "0"), log: logger.child({ script: "x3-019" }),
  });
  const after = await read();
  return { before, after, order: String(r.order.order_number) };
});
out.push("", "Checkout on demo store 201, DEMO-0004, 1 unit (then restoreDemo + assertGapFree):", "");
out.push("| | stock_qty | updated_at (UTC) |", "|---|---|---|");
out.push(`| before | ${value.before.stock_qty} | ${value.before.updated_at} |`);
out.push(`| after ${value.order} | ${value.after.stock_qty} | ${value.after.updated_at} |`);
const bumped = value.after.updated_at > value.before.updated_at && value.after.stock_qty === value.before.stock_qty - 1;
out.push("", `- checkout bumps updated_at: **${bumped ? "yes" : "NO"}**`);
out.push(`- restored: gap-free ${restored.gapFree}, kept ${restored.kept}`);
await dba.end();
await closePool();
const file = path.join(ROOT, "evidence/x3", `migration_019_${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.md`);
fs.writeFileSync(file, out.join("\n") + "\n");
console.log(out.join("\n"));
if (!bumped) process.exitCode = 1;
