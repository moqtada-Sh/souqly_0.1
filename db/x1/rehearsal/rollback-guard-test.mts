// X1: local test of the --rollback guard (db/x1/rollback-guard.mts), in both directions. Never touches the server:
// two fresh local MySQL 8.4 containers and a SYNTHETIC store 201 (one customer, product, order, item, payment).
//   (from backend/) npx tsx ../db/x1/rehearsal/rollback-guard-test.mts
// Scenarios:
//   U  the pure rule (rollbackRefusal) on every fence shape
//   A  0 -> 1 with a fresh target, stopped after the copy: --rollback ALLOWED, the partial copy on shard 1 deleted
//   L  0 -> 1 with rows of the store on shard 1 but no fence row: the move REFUSES to start (leftover)
//   B  after a full 0 -> 1 move, the move back 1 -> 0 stopped after the copy: --rollback REFUSED, nothing deleted on shard 0
//   C  after the hand unfreeze and a completed move back, 0 -> 1 again (shard 1 holds the old fenced copy), stopped after
//      the copy: --rollback REFUSED, the copy on shard 1 kept
// Evidence: evidence/x1/rollback_guard_local_<stamp>.md (the per-run move_*_rehearsal.md files are folded into it).
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import mysql from "mysql2/promise";
import { rollbackRefusal } from "../rollback-guard.mts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const C = [{ name: "souqly-x1g-s0", port: 33316, sid: 20 }, { name: "souqly-x1g-s1", port: 33317, sid: 21 }];
const S = 201;
const db = Object.fromEntries(fs.readFileSync(path.join(ROOT, "db/.env"), "utf8").split(/\r?\n/)
  .filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const out: string[] = [];
const say = (s: string) => { out.push(s); console.log(s); };
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => { if (!ok) failures++; say(`- ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };

// ---------- U: the rule ----------
say("## U. the rule (rollbackRefusal)");
check("fresh target, fence incoming v1, to 1: allowed", rollbackRefusal(1, { state: "incoming", version: 1 }) === null);
check("no target fence (stage 1 never ran), to 1: allowed", rollbackRefusal(1, undefined) === null);
check("target shard 0: refused", rollbackRefusal(0, { state: "incoming", version: 1 }) !== null);
check("target fence incoming v2 (was moved): refused", rollbackRefusal(1, { state: "incoming", version: 2 }) !== null);
check("target fence moved: refused", rollbackRefusal(1, { state: "moved", version: 3 }) !== null);
check("target fence active: refused", rollbackRefusal(1, { state: "active", version: 1 }) !== null);

// ---------- containers ----------
const docker = (...a: string[]) => execFileSync("docker", a, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
for (const c of C) { try { docker("rm", "-f", c.name); } catch { /* not there */ } }
for (const c of C) docker("run", "-d", "--name", c.name, "-p", `127.0.0.1:${c.port}:3306`, "-e", "MYSQL_ALLOW_EMPTY_PASSWORD=yes",
  "-e", "MYSQL_ROOT_HOST=%", "-e", "MYSQL_DATABASE=shopdb_full", "mysql:8.4", `--server-id=${c.sid}`);
const root = (port: number) => mysql.createConnection({ host: "127.0.0.1", port, user: "root", database: "shopdb_full", multipleStatements: true });
const ready = async (port: number) => {
  for (let i = 0; i < 90; i++) { try { const k = await root(port); await k.end(); return; } catch { await new Promise((r) => setTimeout(r, 2000)); } }
  throw new Error(`container on ${port} not ready`);
};
for (const c of C) await ready(c.port);
await new Promise((r) => setTimeout(r, 3000));
for (const c of C) await ready(c.port);
const load = (container: string, file: string) => execFileSync("docker", ["exec", "-i", container, "mysql", "-uroot", "shopdb_full"],
  { input: fs.readFileSync(path.join(ROOT, file)), stdio: ["pipe", "pipe", "inherit"] });
load(C[0]!.name, "db/schema/souqly_final_schema.sql");
load(C[1]!.name, "db/x1/shard1_schema.sql");
const s0 = await root(C[0]!.port), s1 = await root(C[1]!.port);
for (const k of [s0, s1]) {
  await k.query("CREATE USER 'souqly_mover'@'%' IDENTIFIED BY ? REQUIRE SSL", [db.MOVER_PASSWORD]);
  // full DML on both sides (like the one-move grant on shard 0): the guard, not the grants, must stop the delete
  await k.query("GRANT SELECT, INSERT, UPDATE, DELETE ON shopdb_full.* TO 'souqly_mover'@'%'");
  await k.query(`INSERT INTO tenants (id, name, country_code, created_at) VALUES (181, 'Demo tenant', 'PS', NOW());
    INSERT INTO stores (id, tenant_id, name, slug, created_at) VALUES (${S}, 181, 'Demo store', 'demo', NOW());`);
}
await s0.query(`
  INSERT INTO customers (id, tenant_id, store_id, email, first_name, last_name, country_code, created_at) VALUES (9001, 181, ${S}, 'c@demo.test', 'C', 'D', 'PS', NOW());
  INSERT INTO users (id, role, store_id, email, password_hash) VALUES (9001, 'merchant', ${S}, 'm@demo.test', 'x');
  INSERT INTO products (id, tenant_id, store_id, sku, title, category, price, created_at) VALUES (9001, 181, ${S}, 'DEMO-1', 'Lamp', 'home', 10.00, NOW());
  INSERT INTO store_order_seq (store_id, next_seq) VALUES (${S}, 2);
  INSERT INTO orders (id, tenant_id, store_id, customer_id, order_number, status, channel, currency, subtotal, total, item_count, shipping_country, created_at, updated_at)
    VALUES (9001, 181, ${S}, 9001, 'S201-00000001', 'paid', 'web', 'USD', 10.00, 10.00, 1, 'PS', NOW(), NOW());
  INSERT INTO order_items (id, tenant_id, order_id, product_id, quantity, unit_price, line_total) VALUES (9001, 181, 9001, 9001, 1, 10.00, 10.00);
  INSERT INTO payments (id, tenant_id, order_id, provider, status, amount, currency, created_at) VALUES (9001, 181, 9001, 'card', 'captured', 10.00, 'USD', NOW());
  INSERT INTO idempotency_keys (store_id, idem_key, user_id, request_hash, order_id) VALUES (${S}, 'k1', 9001, REPEAT('a', 64), 9001);
  INSERT INTO shards (shard_id, name, id_base) VALUES (0, 'shard0', 1), (1, 'shard1', 1000000000000);
  INSERT INTO shard_map (store_id, shard_id) VALUES (${S}, 0);
  INSERT INTO store_shard_state (store_id, state, version) VALUES (${S}, 'active', 1);`);
say("\ncontainers up: shard 0 (33316) final schema + synthetic store 201 (1 row in each of 8 tables, 1 order); shard 1 (33317) shard1_schema");

// ---------- helpers ----------
const mover = (to: number, ...extra: string[]) => {
  const r = spawnSync("npx", ["tsx", "../db/x1/move-store.mts", "--store", String(S), "--to", String(to),
    "--port0", String(C[0]!.port), "--port1", String(C[1]!.port), "--no-publish", ...extra],
    { cwd: path.join(ROOT, "backend"), shell: true, encoding: "utf8" });
  const text = `${r.stdout}${r.stderr}`;
  const ev = /evidence: (\S+)/.exec(text)?.[1];
  if (ev) fs.rmSync(path.join(ROOT, ev), { force: true }); // folded into this file
  const lines = text.split(/\r?\n/).filter((l) => /STOPPED|refused|REFUSED|rollback done|FLIP|rows deleted|leftover/.test(l));
  say(`\n\`move-store --to ${to} ${extra.join(" ")}\` -> exit ${r.status}\n\`\`\`\n${lines.join("\n")}\n\`\`\``);
  return { status: r.status, text };
};
const count = async (k: mysql.Connection, table: string) => Number(((await k.query(
  table === "order_items" || table === "payments" ? `SELECT COUNT(*) AS n FROM ${table} WHERE order_id IN (SELECT id FROM orders WHERE store_id = ?)`
    : `SELECT COUNT(*) AS n FROM ${table} WHERE store_id = ?`, [S])) as any)[0][0].n);
const rows = async (k: mysql.Connection) => {
  let n = 0; for (const t of ["customers", "users", "products", "store_order_seq", "orders", "order_items", "payments", "idempotency_keys"]) n += await count(k, t);
  return n;
};
const fenceOf = async (k: mysql.Connection) => ((await k.query("SELECT state, version, moved_to FROM store_shard_state WHERE store_id = ?", [S])) as any)[0][0];
const dir = async () => ((await s0.query("SELECT shard_id, state, version FROM shard_map WHERE store_id = ?", [S])) as any)[0][0];
const unfreezeByHand = async (source: mysql.Connection, target: mysql.Connection, fromShard: number) => {
  await source.query("UPDATE store_shard_state SET state = 'active', version = version + 1 WHERE store_id = ? AND state = 'migrating'", [S]);
  await s0.query("UPDATE shard_map SET state = 'active', version = version + 1 WHERE store_id = ? AND state = 'migrating'", [S]);
  await target.query("UPDATE store_shard_state SET state = 'moved', moved_to = ?, version = version + 1 WHERE store_id = ?", [fromShard, S]);
};

const N = await rows(s0); // the store's rows on shard 0 (8)
say(`store 201 rows on shard 0: ${N}`);
// ---------- A: fresh target, rollback allowed ----------
say("\n## A. 0 -> 1, fresh target, stopped after the copy, then --rollback");
let r = mover(1, "--stop-after", "copy");
check("move stopped after the copy (exit 1)", r.status === 1);
check("shard 1 has the partial copy", (await rows(s1)) === N, `${await rows(s1)} rows`);
r = mover(1, "--rollback");
check("rollback allowed (exit 0)", r.status === 0);
check("partial copy deleted on shard 1", (await rows(s1)) === 0);
check("shard 1 fence row removed", (await fenceOf(s1)) === undefined);
check("shard 0 untouched: all rows, fence active", (await rows(s0)) === N && (await fenceOf(s0)).state === "active");

// ---------- L: leftover rows without a fence ----------
say("\n## L. 0 -> 1 with a leftover customer on shard 1 and no fence row");
await s1.query("INSERT INTO customers (id, tenant_id, store_id, email, first_name, last_name, country_code, created_at) VALUES (9001, 181, ?, 'c@demo.test', 'C', 'D', 'PS', NOW())", [S]);
r = mover(1);
check("move refused to start (exit 1)", r.status === 1 && /leftover/.test(r.text));
check("no fence written on shard 1", (await fenceOf(s1)) === undefined);
await s1.query("DELETE FROM customers WHERE store_id = ?", [S]);

// ---------- B: move back to shard 0, rollback refused ----------
say("\n## B. full 0 -> 1, then the move back 1 -> 0 stopped after the copy, then --rollback");
r = mover(1);
check("move 0 -> 1 flipped (exit 0)", r.status === 0 && /FLIP/.test(r.text));
check("directory: shard 1; shard 0 fence moved", Number((await dir()).shard_id) === 1 && (await fenceOf(s0)).state === "moved");
r = mover(0, "--stop-after", "freeze");
check("move back stopped while frozen (exit 1)", r.status === 1);
const f0 = await fenceOf(s0);
check("shard 0 fence is incoming with version > 1", f0.state === "incoming" && Number(f0.version) > 1, `${f0.state} v${f0.version}`);
r = mover(0, "--rollback");
check("rollback REFUSED (exit 1)", r.status === 1 && /--rollback refused/.test(r.text));
check("shard 0 keeps all rows of the store", (await rows(s0)) === N, `${await rows(s0)} rows`);
check("nothing written by the refusal: fence still incoming, directory still migrating",
  (await fenceOf(s0)).state === "incoming" && (await dir()).state === "migrating");
await unfreezeByHand(s1, s0, 1);
check("after the hand unfreeze: directory shard 1 active, shard 0 fence moved",
  Number((await dir()).shard_id) === 1 && (await dir()).state === "active" && (await fenceOf(s0)).state === "moved");

// ---------- C: 0 -> 1 again, shard 1 holds the old copy ----------
say("\n## C. move back 1 -> 0 completed, then 0 -> 1 again (shard 1 holds the old fenced copy), stopped, then --rollback");
r = mover(0);
check("move back 1 -> 0 flipped (exit 0)", r.status === 0 && /FLIP/.test(r.text));
check("shard 1 fence moved, its copy kept", (await fenceOf(s1)).state === "moved" && (await rows(s1)) === N);
r = mover(1, "--stop-after", "copy");
check("move 0 -> 1 stopped after the copy (exit 1)", r.status === 1);
r = mover(1, "--rollback");
check("rollback REFUSED (exit 1)", r.status === 1 && /--rollback refused/.test(r.text));
check("shard 1 keeps all its rows", (await rows(s1)) === N);
check("shard 0 untouched: all rows", (await rows(s0)) === N);

await s0.end(); await s1.end();
for (const c of C) docker("rm", "-f", c.name);
say(`\n**${failures === 0 ? "ALL PASS" : `${failures} FAILED`}** · containers removed`);
const stamp = new Date().toISOString().replace(/\..*/, "").replace(/:/g, "-");
const file = path.join(ROOT, `evidence/x1/rollback_guard_local_${stamp}.md`);
fs.writeFileSync(file, `# X1 · --rollback guard, local test in both directions (${stamp})\n\nLocal containers only (mysql:8.4, synthetic store 201); the course server was not used.\nCommand: \`(from backend/) npx tsx ../db/x1/rehearsal/rollback-guard-test.mts\`\n\n${out.join("\n")}\n`);
console.log(`evidence: ${path.relative(ROOT, file)}`);
process.exitCode = failures ? 1 : 0;
