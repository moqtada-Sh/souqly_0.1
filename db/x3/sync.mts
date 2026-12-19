// X3: MySQL products -> Elasticsearch `products` alias.
//
//   (from backend/) npx tsx ../db/x3/sync.mts full          build products_v<n> from scratch, check the count,
//                                                          move the alias atomically, drop indices older than n-1
//   (from backend/) npx tsx ../db/x3/sync.mts incremental   re-index rows changed since the last run
//                                                          (products.updated_at, migration 019) and new rows
//   (from backend/) npx tsx ../db/x3/sync.mts loop [60]     incremental every N seconds (default 60)
//
// MySQL is read with the app's user with a store predicate in every statement (T03 rule 4): the full load one store
// at a time in keyset pages by id, the incremental run 50 stores per query (store_id IN (...)). The watermark (newest updated_at and id seen) is kept in the index's own _meta, so the state lives with
// the data it describes. Upserts are idempotent: the incremental run overlaps the watermark by 2 s on purpose.
// Merchant edits also reach the index at once through the API's write-through; this sync is the safety net that
// catches everything else (a failed write-through, writes from outside the app such as a restore or a repair).
import { bulk, closePool, es, guardWindow, q } from "./lib.mts";

const ALIAS = "products";
const PAGE = 2000;
const STORE_BATCH = 50; // incremental: stores per query (200 stores -> 4 round trips instead of 200)

export const SETTINGS = {
  number_of_shards: 1,
  number_of_replicas: 0, // single node: a replica could never be assigned
  analysis: {
    filter: {
      en_light: { type: "stemmer", language: "light_english" },
      en_possessive: { type: "stemmer", language: "possessive_english" },
      prefix_2_15: { type: "edge_ngram", min_gram: 2, max_gram: 15 },
    },
    analyzer: {
      // "Deluxe Canvas Yoga Mats" -> deluxe, canvas, yoga, mat ; "Za'atar" -> zaatar-safe via asciifolding
      title_en: { tokenizer: "standard", filter: ["en_possessive", "lowercase", "asciifolding", "en_light"] },
      // search-as-you-type: "yog" matches "yoga" (indexed only; queries use title_en)
      title_prefix: { tokenizer: "standard", filter: ["lowercase", "asciifolding", "prefix_2_15"] },
    },
  },
};
export const MAPPINGS = {
  dynamic: "strict",
  properties: {
    id: { type: "long" },
    tenant_id: { type: "integer" },
    store_id: { type: "integer" },
    sku: { type: "keyword" },
    title: {
      type: "text",
      analyzer: "title_en",
      fields: {
        prefix: { type: "text", analyzer: "title_prefix", search_analyzer: "title_en" },
        raw: { type: "keyword", ignore_above: 200 },
      },
    },
    category: { type: "keyword" },
    price: { type: "scaled_float", scaling_factor: 100 },
    is_active: { type: "boolean" },
    created_at: { type: "date" },
    updated_at: { type: "date" },
  },
};

type Row = {
  id: number; tenant_id: number; store_id: number; sku: string; title: string; category: string;
  price: string; is_active: number; created_at: Date | string; updated_at?: Date | string;
};
/** The app pool returns DATETIME as 'YYYY-MM-DD hh:mm:ss' text in UTC (session time_zone +00:00): to ISO 8601 Z. */
export const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : String(v).replace(" ", "T") + "Z");
export function toDoc(r: Row) {
  return {
    _id: r.id,
    id: Number(r.id),
    tenant_id: Number(r.tenant_id),
    store_id: Number(r.store_id),
    sku: r.sku,
    title: r.title,
    category: r.category,
    price: Number(r.price),
    is_active: Number(r.is_active) === 1,
    created_at: iso(r.created_at),
    ...(r.updated_at ? { updated_at: iso(r.updated_at) } : {}),
  };
}

async function hasUpdatedAt(): Promise<boolean> {
  const r = await q("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'products' AND column_name = 'updated_at'");
  return Number(r[0]?.n) === 1;
}
async function storeIds(): Promise<number[]> {
  return (await q<{ id: number }>("SELECT id FROM stores ORDER BY id")).map((s) => Number(s.id));
}
const COLS = (withUpdated: boolean) =>
  `id, tenant_id, store_id, sku, title, category, price, is_active, created_at${withUpdated ? ", updated_at" : ""}`;

async function aliasTargets(): Promise<string[]> {
  try {
    return Object.keys(await es("GET", `/_alias/${ALIAS}`));
  } catch (e) {
    if (String(e).includes("-> 404")) return [];
    throw e;
  }
}

async function full(): Promise<void> {
  const t0 = performance.now();
  const withUpdated = await hasUpdatedAt();
  const old = await aliasTargets();
  const existing = (await es<{ index: string }[]>("GET", "/_cat/indices/products_v*?format=json&h=index")).map((i) => i.index);
  const n = Math.max(0, ...existing.map((i) => Number(i.replace("products_v", "")) || 0)) + 1;
  const index = `products_v${n}`;
  await es("PUT", `/${index}`, { settings: { ...SETTINGS, refresh_interval: "-1" }, mappings: MAPPINGS });
  let indexed = 0, mysqlRows = 0, maxUpdated = "", maxId = 0;
  for (const sid of await storeIds()) {
    let after = 0;
    for (;;) {
      const rows = await q<Row>(
        `SELECT ${COLS(withUpdated)} FROM products WHERE store_id = ? AND id > ? ORDER BY id LIMIT ${PAGE}`,
        [sid, after],
      );
      if (rows.length === 0) break;
      mysqlRows += rows.length;
      indexed += await bulk(index, rows.map(toDoc));
      for (const r of rows) {
        if (r.updated_at && iso(r.updated_at) > maxUpdated) maxUpdated = iso(r.updated_at);
        if (Number(r.id) > maxId) maxId = Number(r.id);
      }
      after = Number(rows[rows.length - 1]!.id);
      if (rows.length < PAGE) break;
    }
  }
  await es("PUT", `/${index}/_settings`, { index: { refresh_interval: "1s" } });
  await es("POST", `/${index}/_refresh`);
  const count = (await es<{ count: number }>("GET", `/${index}/_count`)).count;
  if (count !== mysqlRows) throw new Error(`count mismatch: MySQL ${mysqlRows}, ${index} ${count}; alias not moved`);
  await es("PUT", `/${index}/_mapping`, { _meta: { watermark_updated_at: maxUpdated || null, watermark_id: maxId } });
  // atomic switch: readers see the old index or the new one, never none
  await es("POST", "/_aliases", {
    actions: [...old.map((i) => ({ remove: { index: i, alias: ALIAS } })), { add: { index, alias: ALIAS } }],
  });
  // keep the new index and the one it replaced (instant rollback: move the alias back); drop anything older
  for (const i of existing) if (!old.includes(i)) await es("DELETE", `/${i}`);
  console.log(
    `full: ${index} ${count} docs (MySQL ${mysqlRows}) in ${Math.round(performance.now() - t0)} ms; alias ${ALIAS} -> ${index}` +
      `; previous kept: ${old.join(", ") || "none"}; updated_at column: ${withUpdated ? "yes" : "no (migration 019 pending)"}`,
  );
}

async function incremental(): Promise<{ changed: number; ms: number }> {
  const t0 = performance.now();
  if (!(await hasUpdatedAt())) throw new Error("products.updated_at does not exist yet (migration 019): run `full` instead");
  const [index] = await aliasTargets();
  if (!index) throw new Error("no products alias yet: run `full` first");
  const meta = (await es("GET", `/${index}/_mapping`))[index].mappings._meta ?? {};
  const since = meta.watermark_updated_at ? new Date(Date.parse(meta.watermark_updated_at) - 2000) : new Date(0);
  const sinceId = Number(meta.watermark_id ?? 0);
  let changed = 0, maxUpdated = meta.watermark_updated_at ?? "", maxId = sinceId;
  const ids = await storeIds();
  for (let i = 0; i < ids.length; i += STORE_BATCH) {
    // changed rows (any UPDATE bumps updated_at, checkouts included) and rows inserted since the last run, for a
    // batch of stores: the store predicate stays (store_id IN the batch), one round trip per 50 stores
    const batch = ids.slice(i, i + STORE_BATCH);
    const rows = await q<Row>(
      `SELECT ${COLS(true)} FROM products WHERE store_id IN (?) AND (updated_at >= ? OR id > ?)`,
      [batch, since, sinceId],
    );
    if (rows.length === 0) continue;
    changed += await bulk(index, rows.map(toDoc));
    for (const r of rows) {
      if (r.updated_at && iso(r.updated_at) > maxUpdated) maxUpdated = iso(r.updated_at);
      if (Number(r.id) > maxId) maxId = Number(r.id);
    }
  }
  if (changed) await es("PUT", `/${index}/_mapping`, { _meta: { watermark_updated_at: maxUpdated, watermark_id: maxId } });
  return { changed, ms: Math.round(performance.now() - t0) };
}

const [cmd = "full", arg] = process.argv.slice(2);
guardWindow();
try {
  if (cmd === "full") await full();
  else if (cmd === "incremental") {
    const r = await incremental();
    console.log(`incremental: ${r.changed} doc(s) re-indexed in ${r.ms} ms`);
  } else if (cmd === "loop") {
    const every = Number(arg ?? 60) * 1000;
    for (;;) {
      guardWindow();
      const r = await incremental();
      console.log(`${new Date().toISOString()} incremental: ${r.changed} doc(s) in ${r.ms} ms`);
      await new Promise((res) => setTimeout(res, every));
    }
  } else {
    console.error("usage: full | incremental | loop [seconds]");
    process.exitCode = 2;
  }
} finally {
  await closePool();
}
