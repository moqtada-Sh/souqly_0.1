// X3 before/after: the same searches on MySQL (the exact T01 statements, LIKE '%word%') and on Elasticsearch.
//
//   (from backend/) npx tsx ../db/x3/compare.mts [--store 1]
//
// Query sets: plain words taken from real titles (like the T01 workload), the same words with a typo (two letters
// swapped), two words that are not next to each other in a title, and word prefixes (search-as-you-type).
// Time on each side is the SERVER time, so the SSH tunnel (~100 ms RTT to MySQL; Elasticsearch is local) does not
// decide the result: MySQL = EXPLAIN ANALYZE actual time of the statement (souqly_dba; it runs the statement),
// Elasticsearch = `took`. The client round trip is reported next to it, with the tunnel note.
// Read-only on both sides. Results: evidence/x3/compare_<stamp>.md + .json.
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { closePool, es, guardWindow, q, ROOT, stamp } from "./lib.mts";

guardWindow();
const STORE = Number(process.argv[process.argv.indexOf("--store") + 1] || 1);
const H = "/*+ MAX_EXECUTION_TIME(5000) */";
const IN_STORE = `SELECT ${H} id, title, price FROM products WHERE store_id = ? AND is_active = 1 AND title LIKE ? ORDER BY title LIMIT 24`;
const MARKET = `SELECT ${H} id, store_id, title, category, price FROM products WHERE is_active = 1 AND title LIKE ? ORDER BY price LIMIT 24`;

const dbEnv = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const dba = await mysql.createConnection({
  host: dbEnv.DB_HOST || "127.0.0.1", port: Number(dbEnv.DB_PORT || 13306),
  user: dbEnv.DBA_USER, password: dbEnv.DBA_PASSWORD, database: dbEnv.DB_NAME || "shopdb_full",
});

// ---- query sets, from real titles of the store ----
const titles = (await q<{ title: string }>("SELECT title FROM products WHERE store_id = ? ORDER BY id LIMIT 400", [STORE])).map((r) => r.title);
const words = [...new Set(titles.flatMap((t) => t.toLowerCase().split(/[^a-z]+/)).filter((w) => w.length >= 4))].sort().filter((_, i) => i % 3 === 0).slice(0, 12);
const typo = (w: string) => w.slice(0, 1) + w[2] + w[1] + w.slice(3); // swap 2nd and 3rd letters
const pairs = titles.slice(0, 40).map((t) => t.toLowerCase().split(" ")).filter((p) => p.length >= 3).slice(0, 6).map((p) => `${p[0]} ${p[2]}`);
const prefixes = words.slice(0, 6).map((w) => w.slice(0, 3));
const sets: [string, string[]][] = [["word", words], ["typo", words.map(typo)], ["two words, not adjacent", pairs], ["prefix (3 letters)", prefixes]];

async function mysqlRun(sql: string, args: unknown[]) {
  const t0 = performance.now();
  const [rows] = (await dba.query(sql, args)) as unknown as [{ title: string }[]];
  const client = performance.now() - t0;
  const [[plan]] = (await dba.query("EXPLAIN ANALYZE " + sql, args)) as unknown as [[Record<string, string>]];
  const m = /actual time=[\d.]+\.\.([\d.]+)/.exec(Object.values(plan)[0] ?? "");
  return { n: rows.length, server: m ? Number(m[1]) : NaN, client, top: rows.slice(0, 3).map((r) => r.title) };
}
async function esRun(text: string, store?: number) {
  const t0 = performance.now();
  const r = await es("POST", "/products/_search", {
    size: 24,
    track_total_hits: false,
    _source: ["title", "price", "store_id"],
    query: {
      bool: {
        filter: [{ term: { is_active: true } }, ...(store ? [{ term: { store_id: store } }] : [])],
        must: [{ multi_match: { query: text, fields: ["title^3", "title.prefix"], fuzziness: "AUTO", operator: "and" } }],
      },
    },
  });
  return { n: r.hits.hits.length, server: r.took, client: performance.now() - t0, top: r.hits.hits.slice(0, 3).map((h: any) => h._source.title) };
}

const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? NaN; };
const rows: any[] = [];
for (const [kind, list] of sets) {
  for (const w of list) {
    const like = `%${w}%`;
    rows.push({ scope: "in store", kind, q: w, mysql: await mysqlRun(IN_STORE, [STORE, like]), es: await esRun(w, STORE) });
    rows.push({ scope: "marketplace", kind, q: w, mysql: await mysqlRun(MARKET, [like]), es: await esRun(w) });
  }
}
await dba.end();
await closePool();

const out: string[] = [];
out.push(`# X3 search comparison: MySQL LIKE vs Elasticsearch (${new Date().toISOString().slice(0, 16)} UTC)`, "");
out.push(`Store ${STORE} for the in-store searches; marketplace = all stores. MySQL statements = db/t01/queries.js`);
out.push(`(search_in_store, search_marketplace). Elasticsearch: bool filter is_active (+ store_id) + multi_match on title`);
out.push(`and title.prefix, fuzziness AUTO, operator and. Server time: MySQL EXPLAIN ANALYZE, Elasticsearch \`took\`.`);
out.push(`Client time includes the network: MySQL is behind the SSH tunnel (~100 ms RTT), Elasticsearch runs on the laptop.`, "");
out.push("| scope | query set | n | MySQL server p50 / p95 ms | ES server p50 / p95 ms | MySQL client p50 ms | ES client p50 ms | zero results MySQL | zero results ES |");
out.push("|---|---|---|---|---|---|---|---|---|");
for (const scope of ["in store", "marketplace"]) for (const [kind] of sets) {
  const g = rows.filter((r) => r.scope === scope && r.kind === kind);
  const f = (xs: number[]) => xs.map((x) => x.toFixed(1));
  out.push(`| ${scope} | ${kind} | ${g.length} | ${f([pct(g.map((r) => r.mysql.server), 50), pct(g.map((r) => r.mysql.server), 95)]).join(" / ")} | ${f([pct(g.map((r) => r.es.server), 50), pct(g.map((r) => r.es.server), 95)]).join(" / ")} | ${pct(g.map((r) => r.mysql.client), 50).toFixed(0)} | ${pct(g.map((r) => r.es.client), 50).toFixed(0)} | ${g.filter((r) => r.mysql.n === 0).length} | ${g.filter((r) => r.es.n === 0).length} |`);
}
out.push("", "## Examples (top 3 titles)", "", "| scope | set | query | MySQL | Elasticsearch |", "|---|---|---|---|---|");
for (const r of rows.filter((_, i) => i % 4 === 0)) out.push(`| ${r.scope} | ${r.kind} | \`${r.q}\` | ${r.mysql.n}: ${r.mysql.top.join("; ") || "—"} | ${r.es.n}: ${r.es.top.join("; ") || "—"} |`);
const dir = path.join(ROOT, "evidence/x3");
fs.mkdirSync(dir, { recursive: true });
const name = `compare_${stamp()}`;
fs.writeFileSync(path.join(dir, name + ".md"), out.join("\n") + "\n");
fs.writeFileSync(path.join(dir, name + ".json"), JSON.stringify(rows, null, 2));
console.log(out.slice(0, 18).join("\n"));
console.log(`\nsaved evidence/x3/${name}.md`);
