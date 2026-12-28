// X2: the admin GMV statement (backend/src/sql/admin.ts, unchanged) on the primary and on the replica, compared row
// by row. Read-only on both (souqly_dba over TLS). (from backend/) npx tsx ../db/x2/compare-report.mts [until] [currency]
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { ADMIN_DAILY_GMV_CURRENCY } from "../../backend/src/sql/admin.ts";
import { windowStart } from "../../backend/src/lib/dates.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const until = process.argv[2] ?? "2026-09-12";
const cur = process.argv[3] ?? "USD";
const since = windowStart(`${until} 23:59:59`, 30);
const run = async (port: number) => {
  const c = await mysql.createConnection({ host: "127.0.0.1", port, user: env.DBA_USER, password: env.DBA_PASSWORD,
    database: env.DB_NAME || "shopdb_full", dateStrings: true, ssl: { rejectUnauthorized: false } });
  const [[who]] = (await c.query("SELECT @@server_id AS id, @@gtid_executed AS g")) as unknown as [[{ id: number; g: string }]];
  const t0 = performance.now();
  const [rows] = await c.query(ADMIN_DAILY_GMV_CURRENCY, [since, `${until} 23:59:59`, cur]);
  const ms = Math.round(performance.now() - t0);
  await c.end();
  return { id: who.id, gtid: who.g, ms, rows: JSON.stringify(rows), n: (rows as unknown[]).length };
};
const p = await run(Number(env.DB_PORT || 13306));
const r = await run(Number(process.env.REPLICA_PORT || 13307));
console.log(`window ${since} .. ${until} 23:59:59, ${cur}`);
console.log(`primary server_id ${p.id}: ${p.n} days, ${p.ms} ms, gtid ${p.gtid}`);
console.log(`replica server_id ${r.id}: ${r.n} days, ${r.ms} ms, gtid ${r.gtid}`);
console.log(`identical rows: ${p.rows === r.rows}`);
if (p.rows !== r.rows) process.exit(1);
