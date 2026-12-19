// Shared by the X3 scripts (sync, orders slice, compare). MySQL through the backend's own pool (souqly_app, every
// statement carries store_id = ?); Elasticsearch through a small fetch client as souqly_indexer (ops/search/.env).
import fs from "node:fs";
import path from "node:path";

process.env.LOG_STDOUT = "false";
const HERE = import.meta.dirname;
export const ROOT = path.resolve(HERE, "../..");
const B = "../../backend";
export const { getPool, closePool } = await import(`${B}/src/db/pool.js`);

/** Never during the nightly backup (00:15–01:00 UTC): the project rule. */
export function guardWindow(): void {
  const d = new Date();
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (m >= 15 && m < 60) {
    console.error("00:15–01:00 UTC is the nightly backup window: not running.");
    process.exit(2);
  }
}

function envFile(p: string): Record<string, string> {
  return Object.fromEntries(
    fs
      .readFileSync(p, "utf8")
      .split(/\r?\n/)
      .filter((l) => /^[A-Z_0-9]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
}
const searchEnv = envFile(path.join(ROOT, "ops/search/.env"));
export const ES_URL = process.env.ES_URL ?? "http://127.0.0.1:9200";
const AUTH = "Basic " + Buffer.from(`souqly_indexer:${searchEnv.ES_INDEXER_PASSWORD}`).toString("base64");

/** One Elasticsearch call; throws with the status and the start of the body on anything but 2xx. */
export async function es<T = any>(method: string, p: string, body?: unknown, ndjson = false): Promise<T> {
  const res = await fetch(ES_URL + p, {
    method,
    headers: { Authorization: AUTH, "Content-Type": ndjson ? "application/x-ndjson" : "application/json" },
    body: body === undefined ? undefined : ndjson ? (body as string) : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ES ${method} ${p} -> ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : ({} as T);
}

/** Bulk-index docs ({_id, ...source}); throws if any item failed. Returns the number indexed. */
export async function bulk(index: string, docs: { _id: string | number; [k: string]: unknown }[]): Promise<number> {
  if (docs.length === 0) return 0;
  const lines = docs.flatMap(({ _id, ...src }) => [JSON.stringify({ index: { _index: index, _id: String(_id) } }), JSON.stringify(src)]);
  const r = await es<{ errors: boolean; items: any[] }>("POST", "/_bulk", lines.join("\n") + "\n", true);
  if (r.errors) {
    const bad = r.items.find((i) => i.index?.error);
    throw new Error(`bulk into ${index}: ${JSON.stringify(bad?.index?.error).slice(0, 300)}`);
  }
  return docs.length;
}

export async function q<T = Record<string, any>>(sql: string, args: unknown[] = []): Promise<T[]> {
  const [rows] = await getPool().query(sql, args);
  return rows as T[];
}

export function stamp(): string {
  return new Date().toISOString().slice(0, 19).replace(/:/g, "-");
}
