// X2: demo store 201 on the primary and on the replica after a run (restoreDemo must have replicated): GTID sets,
// order numbering, products state, and assertGapFree on the primary. Read-only, small (store 201 only, indexed).
//   (from backend/) npx tsx ../db/x2/compare-demo.mts
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { closePool, demo } from "../t05/lib.mts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const Q = [
  ["gtid_executed", "SELECT @@global.gtid_executed AS v"],
  ["orders of 201 (count, max number)", "SELECT CONCAT(COUNT(*), ' / ', COALESCE(MAX(order_number), '-')) AS v FROM orders WHERE store_id = 201"],
  ["store_order_seq.next_seq", "SELECT next_seq AS v FROM store_order_seq WHERE store_id = 201"],
  ["products of 201 (checksum of id, stock, price, active)", "SELECT CONCAT(COUNT(*), ' / ', SUM(CRC32(CONCAT_WS('|', id, stock_qty, price, is_active)))) AS v FROM products WHERE store_id = 201"],
  ["S201-00000001", "SELECT CONCAT(id, ' ', status) AS v FROM orders WHERE store_id = 201 AND order_number = 'S201-00000001'"],
  ["max(orders.id) global", "SELECT MAX(id) AS v FROM orders"],
] as const;
const read = async (port: number) => {
  const c = await mysql.createConnection({ host: "127.0.0.1", port, user: env.DBA_USER, password: env.DBA_PASSWORD,
    database: env.DB_NAME || "shopdb_full", dateStrings: true, ssl: { rejectUnauthorized: false } });
  const out: string[] = [];
  for (const [, sql] of Q) out.push(String(((await c.query(sql)) as unknown as [{ v: unknown }[]])[0][0]?.v));
  await c.end();
  return out;
};
await demo.assertGapFree();
const p = await read(Number(env.DB_PORT || 13306));
const r = await read(Number(process.env.REPLICA_PORT || 13307));
console.log(`| check | primary | replica | equal |\n|---|---|---|---|`);
Q.forEach(([name], i) => console.log(`| ${name} | ${p[i]} | ${r[i]} | ${p[i] === r[i] ? "yes" : "**NO**"} |`));
console.log(`\nassertGapFree (primary): passed`);
await closePool();
if (p.some((v, i) => v !== r[i])) process.exit(1);
