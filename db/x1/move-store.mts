// X1: move one store between shards online (docs/sharding.md §4). NOT RUN YET: every run needs approval, store 201 or
// the one real store the audit picks, never during 00:15-01:00 UTC (nightly backup).
//
//   (from backend/) npx tsx ../db/x1/move-store.mts --store 201 --to 1 --dry-run     preflight + plan, no write
//   (from backend/) npx tsx ../db/x1/move-store.mts --store 201 --to 1               copy, freeze, delta, verify, flip
//   (from backend/) npx tsx ../db/x1/move-store.mts --store 201 --to 1 --rollback    undo a move that did not flip
//   --rollback refuses, with no write, when the target held a copy of the store before this move (a move back to
//   shard 0, or a target fenced 'moved' by an earlier move): it would delete that copy (db/x1/rollback-guard.mts)
//   after a flip, the way back is a move in the other direction: --store 201 --to 0 (refused once the store has rows
//   created on shard 1: their ids >= 10^12 would push shard 0's AUTO_INCREMENT into shard 1's range, §7)
// Rehearsal (local containers): --port0 N --port1 N; --stop-after incoming|copy|freeze|delta|verify simulates a
// failure after that stage (then --rollback); --hold-freeze-ms N keeps the store frozen N ms; --no-publish leaves the API caches stale (the fence must catch it);
// evidence files get the suffix _rehearsal.
//
// Connections: user souqly_mover (MOVER_PASSWORD in db/.env, never printed), TLS, through the tunnel: shard 0 on
// DB_PORT (13306), shard 1 on SHARD1_PORT (13308). Shard 0 also holds the directory (shard_map).
// Writes: on the TARGET, the store's rows (INSERT ... ON DUPLICATE KEY UPDATE, ids kept) and its fence row; on the
// SOURCE, only its fence row; on shard 0, the store's shard_map row (compare-and-set on version). Nothing is ever
// deleted on the source: after the flip the source copy stays, fenced 'moved' (no deletion before submission).
// Every statement names the store (store_id = ?, or the store's orders for child tables) and reads by PK chunks.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import mysql from "mysql2/promise";
import { rollbackRefusal, REFUSAL_HELP } from "./rollback-guard.mts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const CHUNK = 2000;
// FK order (parents first). Deletes on the target run in the reverse order.
const TABLES = [
  "customers", "users", "products", "store_order_seq", "orders", "order_items", "payments", "events",
  "idempotency_keys",
] as const;

// ---------- arguments and connections ----------
const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const storeId = Number(opt("store"));
const to = Number(opt("to"));
const dryRun = flag("dry-run");
const rollback = flag("rollback");
const stopAfter = opt("stop-after");
const rehearsal = opt("port0") !== undefined;
const ID_BASE_SHARD1 = 1_000_000_000_000n;
if (!Number.isInteger(storeId) || storeId <= 0 || !(to === 0 || to === 1)) {
  console.error("usage: move-store.mts --store <id> --to <0|1> [--dry-run | --rollback]");
  process.exit(2);
}
const from = to === 1 ? 0 : 1;

const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
if (!env.MOVER_PASSWORD) { console.error("MOVER_PASSWORD missing in db/.env"); process.exit(2); }
const ports: Record<number, number> = {
  0: Number(opt("port0") ?? env.DB_PORT ?? 13306), 1: Number(opt("port1") ?? env.SHARD1_PORT ?? 13308),
};
const connect = (shard: number) => mysql.createConnection({
  host: "127.0.0.1", port: ports[shard], user: env.MOVER_USER || "souqly_mover", password: env.MOVER_PASSWORD,
  database: env.DB_NAME || "shopdb_full", dateStrings: true, supportBigNumbers: true, bigNumberStrings: true,
  ssl: { rejectUnauthorized: false }, typeCast: jsonAsText,
});
// JSON columns (events.properties) are read as their text and written back as text: mysql2 would otherwise parse
// them into objects, and an object bound to a placeholder becomes '[object Object]' (found in the rehearsal).
function jsonAsText(field: { type: string; string: (enc?: string) => string | null }, next: () => unknown) {
  return field.type === "JSON" ? field.string("utf8") : next();
}
type Conn = mysql.Connection;
type Row = Record<string, unknown>;
const q = async (c: Conn, sql: string, p: unknown[] = []) => (await c.query(sql, p))[0] as Row[];
const exec = async (c: Conn, sql: string, p: unknown[] = []) => (await c.query(sql, p))[0] as mysql.ResultSetHeader;

// ---------- log (timestamps are the downtime evidence) ----------
const stamp = new Date().toISOString().replace(/\..*/, "").replace(/:/g, "-");
const lines: string[] = [];
const log = (msg: string) => { const l = `${new Date().toISOString()}  ${msg}`; lines.push(l); console.log(l); };
const fail = (msg: string): never => { throw new Error(msg); };
const id = (s: string) => `\`${s.replace(/`/g, "")}\``;

// ---------- table shape, read from information_schema of the source ----------
interface Shape { table: string; cols: string[]; pk: string; pkCols: string[]; pred: string }
async function shapes(c: Conn): Promise<Shape[]> {
  const out: Shape[] = [];
  for (const table of TABLES) {
    const cols = (await q(c, `SELECT column_name AS c, extra AS x, column_key AS k FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position`, [table]));
    if (!cols.length) fail(`table ${table} missing on the source`);
    const names = cols.filter((r) => !String(r.x).includes("GENERATED")).map((r) => String(r.c));
    const pk = names.includes("id") ? "id" : names.includes("store_id") ? "store_id" : fail(`${table}: no id`);
    const pkCols = cols.filter((r) => r.k === "PRI").map((r) => String(r.c)); // the real primary key (may be composite)
    // the store predicate: its own store_id, else through its order (child tables without store_id)
    const pred = names.includes("store_id") ? "store_id = ?"
      : names.includes("order_id") ? "order_id IN (SELECT id FROM orders WHERE store_id = ?)"
      : fail(`${table}: no store_id and no order_id, cannot scope it to one store`);
    out.push({ table, cols: names, pk, pkCols, pred });
  }
  return out;
}

// ---------- chunks: (lo, hi] ranges of the PK on the source, contiguous, the last one open ----------
interface Chunk { lo: string | null; hi: string | null }
async function chunks(c: Conn, s: Shape): Promise<Chunk[]> {
  const out: Chunk[] = [];
  let lo: string | null = null;
  for (;;) {
    const r = await q(c, `SELECT ${id(s.pk)} AS k FROM ${id(s.table)} WHERE ${s.pred}${lo === null ? "" : ` AND ${id(s.pk)} > ?`}
       ORDER BY ${id(s.pk)} LIMIT 1 OFFSET ${CHUNK - 1}`, lo === null ? [storeId] : [storeId, lo]);
    if (!r.length) { out.push({ lo, hi: null }); return out; }
    const hi = String(r[0]!.k);
    out.push({ lo, hi });
    lo = hi;
  }
}
const range = (s: Shape, ch: Chunk) => {
  const w: string[] = [s.pred]; const p: unknown[] = [storeId];
  if (ch.lo !== null) { w.push(`${id(s.pk)} > ?`); p.push(ch.lo); }
  if (ch.hi !== null) { w.push(`${id(s.pk)} <= ?`); p.push(ch.hi); }
  return { where: w.join(" AND "), params: p };
};
async function checksum(c: Conn, s: Shape, ch: Chunk): Promise<string> {
  const { where, params } = range(s, ch);
  const cols = s.cols.map((n) => `COALESCE(${id(n)}, '\\\\N')`).join(", ");
  const r = await q(c, `SELECT COUNT(*) AS n, COALESCE(BIT_XOR(CRC32(CONCAT_WS('#', ${cols}))), 0) AS x
     FROM ${id(s.table)} WHERE ${where}`, params);
  return `${r[0]!.n}/${r[0]!.x}`;
}
// An id on the target that belongs to ANOTHER store would be overwritten by the upsert: refuse instead.
async function assertNoForeignIds(dst: Conn, s: Shape, ids: unknown[]) {
  if (s.pk !== "id" || !ids.length) return;
  const other = s.cols.includes("store_id") ? "store_id <> ?" : "order_id NOT IN (SELECT id FROM orders WHERE store_id = ?)";
  const r = await q(dst, `SELECT COUNT(*) AS n FROM ${id(s.table)} WHERE id IN (?) AND ${other}`, [ids, storeId]);
  if (Number(r[0]!.n)) fail(`${s.table}: ${r[0]!.n} ids already used by another store on the target`);
}
async function copy(src: Conn, dst: Conn, s: Shape, ch: Chunk): Promise<number> {
  const { where, params } = range(s, ch);
  const rows = await q(src, `SELECT ${s.cols.map(id).join(", ")} FROM ${id(s.table)} WHERE ${where}`, params);
  if (!rows.length) return 0;
  await assertNoForeignIds(dst, s, rows.map((r) => r[s.pk]));
  const cols = s.cols.map(id).join(", ");
  const upd = s.cols.filter((n) => n !== s.pk).map((n) => `${id(n)} = VALUES(${id(n)})`).join(", ");
  await exec(dst, `INSERT INTO ${id(s.table)} (${cols}) VALUES ? ON DUPLICATE KEY UPDATE ${upd || `${id(s.pk)} = ${id(s.pk)}`}`,
    [rows.map((r) => s.cols.map((n) => r[n]))]);
  return rows.length;
}
// Delta: rows in this range on the target that the source no longer has (children are handled before parents).
// Keys compare by the table's whole primary key (orders: id; idempotency_keys: store_id + idem_key; store_order_seq:
// store_id), so a composite key or a table without `id` is handled the same way (found in the rehearsal).
async function deleteMissing(src: Conn, dst: Conn, s: Shape, ch: Chunk): Promise<number> {
  const { where, params } = range(s, ch);
  const cols = s.pkCols.map(id).join(", ");
  const keys = async (c: Conn) => new Map((await q(c, `SELECT ${cols} FROM ${id(s.table)} WHERE ${where}`, params))
    .map((r) => { const t = s.pkCols.map((k) => r[k]); return [JSON.stringify(t.map(String)), t] as const; }));
  const [a, b] = [await keys(src), await keys(dst)];
  const gone = [...b].filter(([k]) => !a.has(k)).map(([, t]) => t);
  if (!gone.length) return 0;
  return (await exec(dst, `DELETE FROM ${id(s.table)} WHERE (${cols}) IN (?)`, [gone])).affectedRows;
}
async function deleteRange(dst: Conn, s: Shape, ch: Chunk): Promise<number> {
  const { where, params } = range(s, ch);
  // a subquery on the same table is not allowed in DELETE: read the ids first, delete by PK in batches
  let n = 0;
  for (;;) {
    const ids = (await q(dst, `SELECT ${id(s.pk)} AS k FROM ${id(s.table)} WHERE ${where} LIMIT 1000`, params)).map((r) => r.k);
    if (!ids.length) return n;
    n += (await exec(dst, `DELETE FROM ${id(s.table)} WHERE ${id(s.pk)} IN (?)`, [ids])).affectedRows;
  }
}

// ---------- fence and directory ----------
const fence = async (c: Conn) => (await q(c, "SELECT state, version, moved_to FROM store_shard_state WHERE store_id = ?", [storeId]))[0];
const dirRow = async (g: Conn) => (await q(g, "SELECT shard_id, state, version FROM shard_map WHERE store_id = ?", [storeId]))[0];
async function publish(version: number) {
  if (flag("no-publish")) { log(`publish skipped (--no-publish: rehearsal of a stale directory cache), version ${version}`); return; }
  // the API's directory cache drops the entry at once; without Redis its 5 s TTL still catches up
  try {
    const Redis = createRequire(path.join(ROOT, "backend/package.json"))("ioredis");
    const r = new Redis(env.REDIS_URL || "redis://127.0.0.1:6379", { maxRetriesPerRequest: 1, lazyConnect: true });
    await r.connect(); await r.publish("souqly:shard_map", JSON.stringify({ storeId, version })); await r.quit();
    log(`published souqly:shard_map {storeId: ${storeId}, version: ${version}}`);
  } catch (e) { log(`Redis publish skipped (${(e as Error).message}); caches refresh within the TTL`); }
}
async function casDirectory(g: Conn, set: string, version: number, p: unknown[] = []): Promise<number> {
  const r = await exec(g, `UPDATE shard_map SET ${set}, version = version + 1 WHERE store_id = ? AND version = ?`,
    [...p, storeId, version]);
  if (r.affectedRows !== 1) fail(`shard_map compare-and-set lost (version ${version} changed): stop, nothing flipped`);
  return version + 1;
}

// ---------- main ----------
const src = await connect(from);
const dst = await connect(to);
const glob = from === 0 ? src : dst;
let froze = false;
try {
  log(`move store ${storeId}: shard ${from} -> shard ${to}${dryRun ? " (dry run)" : rollback ? " (rollback)" : ""}`);
  const dir = await dirRow(glob) ?? fail("store not in shard_map");
  const sf = await fence(src); const tf = await fence(dst);
  log(`directory: shard ${dir.shard_id} ${dir.state} v${dir.version}; source fence ${sf?.state ?? "none"}; target fence ${tf?.state ?? "none"}`);

  if (rollback) {
    if (Number(dir.shard_id) !== from) fail("the directory already points at the target: after a flip, move back with --to");
    const refusal = rollbackRefusal(to, tf as { state: string; version: number } | undefined);
    if (refusal) { log(REFUSAL_HELP); fail(`--rollback refused: ${refusal}`); }
    if (sf?.state === "migrating") {
      await exec(src, "UPDATE store_shard_state SET state = 'active', version = version + 1 WHERE store_id = ? AND state = 'migrating'", [storeId]);
      log("source fence -> active");
    }
    if (dir.state !== "active") await publish(await casDirectory(glob, "state = 'active'", Number(dir.version)));
    const sh = await shapes(src);
    for (const s of [...sh].reverse()) log(`target ${s.table}: ${await deleteRange(dst, s, { lo: null, hi: null })} rows deleted`);
    await exec(dst, "DELETE FROM store_shard_state WHERE store_id = ? AND state IN ('incoming', 'migrating')", [storeId]);
    log("target fence row removed; rollback done, the store is served by the source as before");
  } else {
    // 0. preflight
    if (Number(dir.shard_id) !== from || dir.state !== "active") fail("the directory must say: source shard, active");
    if (sf?.state !== "active") fail("source fence must be active");
    if (tf && tf.state !== "moved" && tf.state !== "incoming") fail(`target fence is ${tf.state}`);
    if (!(await q(dst, "SELECT 1 FROM stores WHERE id = ?", [storeId])).length) fail("target has no copy of the stores row");
    const sh = await shapes(src);
    // no fence row on the target but rows of the store there: a leftover nobody fenced. Refuse to start, so a
    // fence of version 1 always means "created by this move" (the rollback guard relies on it).
    if (!tf) for (const s of sh) {
      const n = Number((await q(dst, `SELECT COUNT(*) AS n FROM ${id(s.table)} WHERE ${s.pred}`, [storeId]))[0]!.n);
      if (n) fail(`target has ${n} ${s.table} rows of this store but no fence row: a leftover, clean it up by hand first`);
    }
    for (const s of sh) {
      const r = (await q(src, `SELECT COUNT(*) AS n${s.pk === "id" ? ", MAX(id) AS hi" : ""} FROM ${id(s.table)} WHERE ${s.pred}`, [storeId]))[0]!;
      log(`preflight ${s.table}: ${r.n} rows (scoped by ${s.pred.startsWith("store_id") ? "store_id" : "the store's orders"})`);
      if (to === 0 && r.hi != null && BigInt(String(r.hi)) >= ID_BASE_SHARD1)
        fail(`${s.table} has ids from shard 1's range (max ${r.hi}): moving them to shard 0 would push its AUTO_INCREMENT to >= 10^12 (§7)`);
    }
    const stop = (stage: string) => { if (stopAfter === stage) fail(`--stop-after ${stage} (rehearsal: simulated failure)`); };
    if (dryRun) { log("dry run: no write made"); }
    else {
      // 1. target fence incoming: the target refuses writes and the scatter-gather ignores its copy
      await exec(dst, `INSERT INTO store_shard_state (store_id, state, version) VALUES (?, 'incoming', 1)
         ON DUPLICATE KEY UPDATE state = 'incoming', moved_to = NULL, version = version + 1`, [storeId]);
      log("1 target fence -> incoming");
      stop("incoming");
      // 2. bulk copy while the store keeps selling, from ONE consistent snapshot of the source: parents and children
      //    are read at the same instant, so every child's FK target is in the copy (orders before items, etc.)
      await src.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
      for (const s of sh) {
        const cs = await chunks(src, s); let n = 0;
        for (const ch of cs) n += await copy(src, dst, s, ch);
        log(`2 copied ${s.table}: ${n} rows in ${cs.length} chunks`);
      }
      await src.query("COMMIT");
      stop("copy");
      // 3. freeze: directory migrating (new requests get 503), then the source fence (waits for in-flight writers)
      const tFreeze = Date.now();
      let v = await casDirectory(glob, "state = 'migrating'", Number(dir.version));
      froze = true;
      await exec(src, "UPDATE store_shard_state SET state = 'migrating', version = version + 1 WHERE store_id = ? AND state = 'active'", [storeId]);
      await publish(v);
      log("3 FREEZE: directory + source fence migrating (writes of this store now get 503)");
      stop("freeze");
      const hold = Number(opt("hold-freeze-ms") ?? 0); // rehearsal only: a longer freeze, so the driver sees the 503s
      if (hold && rehearsal) { log(`holding the freeze ${hold} ms (rehearsal)`); await new Promise((r) => setTimeout(r, hold)); }
      // the source is frozen for this store (the fence UPDATE waited for in-flight writers): one snapshot for the
      // delta and the verify, committed before the flip writes the source fence
      await src.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
      // 4. delta by chunk checksums: deletes children first, copies parents first
      const bad = new Map<string, Chunk[]>();
      for (const s of sh) {
        const cs = await chunks(src, s);
        const diff: Chunk[] = [];
        for (const ch of cs) if (await checksum(src, s, ch) !== await checksum(dst, s, ch)) diff.push(ch);
        // target rows below the first or above the last source chunk are covered: the ranges are contiguous
        bad.set(s.table, diff);
      }
      // upsert changed and new rows (parents first), then drop rows the source no longer has (children first);
      // no range delete: a changed parent (e.g. stock_qty of a product) must not be deleted under its children
      let up = 0, del = 0;
      for (const s of sh) for (const ch of bad.get(s.table)!) up += await copy(src, dst, s, ch);
      for (const s of [...sh].reverse()) for (const ch of bad.get(s.table)!) del += await deleteMissing(src, dst, s, ch);
      log(`4 delta: ${[...bad].map(([t, c]) => `${t} ${c.length}`).join(", ")} chunks differed; ${up} rows upserted, ${del} deleted`);
      stop("delta");
      // 5. verify: the whole store, every table, both sides
      for (const s of sh) {
        const a = await checksum(src, s, { lo: null, hi: null }); const b = await checksum(dst, s, { lo: null, hi: null });
        log(`5 verify ${s.table}: source ${a} target ${b} ${a === b ? "equal" : "DIFFERENT"}`);
        if (a !== b) fail(`verify failed on ${s.table}: still frozen; run --rollback`);
      }
      await src.query("COMMIT");
      stop("verify");
      // 6. flip: target fence active, directory CAS to the target, source fence moved
      await exec(dst, "UPDATE store_shard_state SET state = 'active', moved_to = NULL, version = version + 1 WHERE store_id = ?", [storeId]);
      v = await casDirectory(glob, "shard_id = ?, state = 'active'", v, [to]);
      await exec(src, "UPDATE store_shard_state SET state = 'moved', moved_to = ?, version = version + 1 WHERE store_id = ?", [to, storeId]);
      froze = false;
      await publish(v);
      log(`6 FLIP: store ${storeId} served by shard ${to}; source copy kept, fenced moved (write freeze ${Date.now() - tFreeze} ms)`);
      log("7 no deletion on the source before the submission (docs/sharding.md §4)");
    }
  }
} catch (e) {
  log(`STOPPED: ${(e as Error).message}${froze ? " -- the store is FROZEN: run --rollback (or fix and re-run)" : ""}`);
  process.exitCode = 1;
} finally {
  await src.end(); await dst.end();
  const out = path.join(ROOT, `evidence/x1/move_${storeId}_${stamp}${dryRun ? "_dry" : rollback ? "_rollback" : ""}${rehearsal ? "_rehearsal" : ""}.md`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `# X1 move of store ${storeId}: shard ${from} -> ${to}\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`);
  console.log(`evidence: ${path.relative(ROOT, out)}`);
}
