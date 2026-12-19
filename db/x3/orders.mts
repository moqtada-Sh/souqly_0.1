// X4: orders of the last 90 days before the data anchor -> Elasticsearch, for the Kibana orders dashboard.
//
//   (from backend/) npx tsx ../db/x3/orders.mts estimate   index 5,000 real orders into a scratch index, measure
//                                                          its size after force-merge, project to the full window
//   (from backend/) npx tsx ../db/x3/orders.mts load       every order in the window (no sampling) -> orders-90d_v<n>,
//                                                          count check, alias `orders` moved atomically
//
// Window: (REPORT_ANCHOR - 90 days, REPORT_ANCHOR 23:59:59]. The dataset ends on 2026-09-12 (backend .env
// REPORT_ANCHOR); demo checkouts dated today are outside it. Platform-wide analytics read (all stores, like the admin
// GMV report), so it runs as souqly_dba, never as the app. Read in 6-hour windows on idx_orders_created (EXPLAIN:
// range on idx_orders_created, no filesort; 914,409 orders in the window, counted on the index). Only the columns the
// dashboard needs. Never between 00:15 and 01:00 UTC.
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { bulk, closePool, es, guardWindow, ROOT } from "./lib.mts";

guardWindow();
const be = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "backend/.env"), "utf8").split(/\r?\n/).filter((l) => /^REPORT_ANCHOR=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const ANCHOR_DAY = be.REPORT_ANCHOR ?? "2026-09-12";
const END = new Date(`${ANCHOR_DAY}T23:59:59Z`);
const START = new Date(END.getTime() - 90 * 86_400_000);
const STEP = 6 * 3_600_000;
const LIMIT_BYTES = 500 * 1024 * 1024;

const dbEnv = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const dba = await mysql.createConnection({
  host: dbEnv.DB_HOST || "127.0.0.1", port: Number(dbEnv.DB_PORT || 13306), user: dbEnv.DBA_USER,
  password: dbEnv.DBA_PASSWORD, database: dbEnv.DB_NAME || "shopdb_full", dateStrings: true, timezone: "+00:00",
});

const MAPPINGS = {
  dynamic: "strict",
  properties: {
    id: { type: "long" }, tenant_id: { type: "integer" }, store_id: { type: "keyword" },
    status: { type: "keyword" }, channel: { type: "keyword" }, currency: { type: "keyword" },
    total: { type: "scaled_float", scaling_factor: 100 }, item_count: { type: "short" },
    shipping_country: { type: "keyword" }, created_at: { type: "date" },
  },
};
const SQL = `SELECT id, tenant_id, store_id, status, channel, currency, total, item_count, shipping_country, created_at
  FROM orders FORCE INDEX (idx_orders_created) WHERE created_at > ? AND created_at <= ?`;
const sqlTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
type O = Record<string, string | number>;
const doc = (r: O) => ({
  _id: r.id as number, id: Number(r.id), tenant_id: Number(r.tenant_id), store_id: String(r.store_id),
  status: r.status, channel: r.channel, currency: r.currency, total: Number(r.total), item_count: Number(r.item_count),
  shipping_country: r.shipping_country, created_at: String(r.created_at).replace(" ", "T") + "Z",
});
async function windowRows(from: Date, to: Date): Promise<O[]> {
  const [rows] = (await dba.query(SQL, [sqlTime(from), sqlTime(to)])) as unknown as [O[]];
  return rows;
}
async function sizeOf(index: string): Promise<{ docs: number; bytes: number }> {
  await es("POST", `/${index}/_refresh`);
  await es("POST", `/${index}/_forcemerge?max_num_segments=1`);
  const s = await es("GET", `/${index}/_stats/docs,store`);
  return { docs: s._all.primaries.docs.count, bytes: s._all.primaries.store.size_in_bytes };
}

const cmd = process.argv[2] ?? "estimate";
try {
  const total = Number(((await dba.query(
    "SELECT COUNT(*) AS n FROM orders FORCE INDEX (idx_orders_created) WHERE created_at > ? AND created_at <= ?",
    [sqlTime(START), sqlTime(END)],
  )) as unknown as [{ n: number }[]])[0][0]?.n);
  console.log(`window ${sqlTime(START)} .. ${sqlTime(END)} UTC: ${total} orders`);
  if (cmd === "estimate") {
    const idx = "orders-sizecheck";
    await es("DELETE", `/${idx}`).catch(() => undefined);
    await es("PUT", `/${idx}`, { settings: { number_of_shards: 1, number_of_replicas: 0 }, mappings: MAPPINGS });
    // whole 6-hour windows spread over the 90 days until 5,000 docs (a fair mix of days and hours)
    let n = 0;
    for (let t = START.getTime(), i = 0; n < 5000 && t < END.getTime(); t += STEP * 23, i++) {
      const rows = await windowRows(new Date(t), new Date(t + STEP));
      n += await bulk(idx, rows.slice(0, 5000 - n).map(doc));
    }
    const s = await sizeOf(idx);
    const perDoc = s.bytes / s.docs;
    const projected = perDoc * total;
    await es("DELETE", `/${idx}`);
    console.log(`sample ${s.docs} docs = ${(s.bytes / 1024).toFixed(0)} KiB after force-merge -> ${perDoc.toFixed(1)} B/doc`);
    console.log(`projected for ${total} orders: ${(projected / 1048576).toFixed(0)} MiB (limit 500 MiB): ${projected < LIMIT_BYTES ? "UNDER: load all 90 days" : "OVER: load the last 45 days"}`);
  } else if (cmd === "load") {
    const days = process.argv[3] === "45" ? 45 : 90;
    const from = new Date(END.getTime() - days * 86_400_000);
    const existing = (await es<{ index: string }[]>("GET", "/_cat/indices/orders-*?format=json&h=index")).map((i) => i.index);
    const n = Math.max(0, ...existing.map((i) => Number(i.replace(/^orders-\d+d_v/, "")) || 0)) + 1;
    const index = `orders-${days}d_v${n}`;
    await es("PUT", `/${index}`, { settings: { number_of_shards: 1, number_of_replicas: 0, refresh_interval: "-1" }, mappings: MAPPINGS });
    const t0 = performance.now();
    let loaded = 0;
    for (let t = from.getTime(); t < END.getTime(); t += STEP) {
      const rows = await windowRows(new Date(t), new Date(Math.min(t + STEP, END.getTime())));
      loaded += await bulk(index, rows.map(doc));
      if (((t - from.getTime()) / STEP) % 40 === 0) console.log(`  ${new Date(t).toISOString().slice(0, 13)} ${loaded}`);
    }
    await es("PUT", `/${index}/_settings`, { index: { refresh_interval: "1s" } });
    const s = await sizeOf(index);
    const expect = days === 90 ? total : loaded;
    if (s.docs !== expect) throw new Error(`count mismatch: ${expect} in MySQL, ${s.docs} in ${index}`);
    const old = Object.keys(await es("GET", "/_alias/orders").catch(() => ({})));
    await es("POST", "/_aliases", { actions: [...old.map((i) => ({ remove: { index: i, alias: "orders" } })), { add: { index, alias: "orders" } }] });
    console.log(`load: ${index} ${s.docs} docs, ${(s.bytes / 1048576).toFixed(0)} MiB, ${Math.round((performance.now() - t0) / 1000)} s; alias orders -> ${index}`);
  }
} finally {
  await dba.end();
  await closePool();
}
