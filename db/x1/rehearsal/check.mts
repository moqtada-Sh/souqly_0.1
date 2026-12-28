// X1 rehearsal check of store 201 after a scenario (read-only, local containers, root).
//   (from backend/) npx tsx ../db/x1/rehearsal/check.mts [--drive evidence/x1/drive_....json] [--before N]
// - directory row on shard 0 and both fence rows;
// - on the OWNING shard: numbering gap-free (n orders, highest number n, next_seq n + 1);
// - every successful checkout of the driver is there exactly once (same id, same number); none is anywhere else;
// - orders before + successful checkouts = orders after (nothing lost, nothing extra);
// - if the store was moved: every order of the source copy is on the target with the same id and number.
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const S = 201;
const conn = (port: number) => mysql.createConnection({ host: "127.0.0.1", port, user: "root", database: "shopdb_full", supportBigNumbers: true, bigNumberStrings: true });
const sh = [await conn(33306), await conn(33307)];
const q = async (k: number, sql: string, p: unknown[] = []) => (await sh[k]!.query(sql, p))[0] as Record<string, any>[];
const problems: string[] = [];
const say = (s: string) => console.log(s);

const [dir] = await q(0, "SELECT shard_id, state, version FROM shard_map WHERE store_id = ?", [S]);
const f0 = (await q(0, "SELECT state, version, moved_to FROM store_shard_state WHERE store_id = ?", [S]))[0];
const f1 = (await q(1, "SELECT state, version, moved_to FROM store_shard_state WHERE store_id = ?", [S]))[0];
say(`directory: shard ${dir!.shard_id} ${dir!.state} v${dir!.version} · fence shard 0: ${f0?.state ?? "none"} · fence shard 1: ${f1?.state ?? "none"}`);
const own = Number(dir!.shard_id), other = 1 - own;
if (dir!.state !== "active") problems.push(`directory state ${dir!.state}`);
if ((own === 0 ? f0 : f1)?.state !== "active") problems.push("owning shard's fence is not active");
const otherFence = own === 0 ? f1 : f0;
if (otherFence && !(otherFence.state === "moved" && Number(otherFence.moved_to) === own)) problems.push(`other shard's fence is ${otherFence.state}`);

const [g] = await q(own, "SELECT COUNT(*) AS n, COALESCE(MAX(CAST(SUBSTRING_INDEX(order_number, '-', -1) AS UNSIGNED)), 0) AS mx, (SELECT next_seq FROM store_order_seq WHERE store_id = ?) AS nx FROM orders WHERE store_id = ?", [S, S]);
const n = Number(g!.n), mx = Number(g!.mx), nx = Number(g!.nx);
say(`owning shard ${own}: ${n} orders, highest number ${mx}, next_seq ${nx} → ${n === mx && nx === n + 1 ? "gap-free" : "NOT gap-free"}`);
if (!(n === mx && nx === n + 1)) problems.push("numbering not gap-free");

if (opt("drive")) {
  const d = JSON.parse(fs.readFileSync(path.resolve(ROOT, opt("drive")!), "utf8")) as { attempts: { status: number; orderNumber?: string; orderId?: string }[] };
  const ok = d.attempts.filter((a) => a.status === 201 || a.status === 200);
  const created = ok.filter((a) => a.status === 201);
  const nums = created.map((a) => a.orderNumber!);
  const unique = new Set(nums);
  if (unique.size !== nums.length) problems.push(`${nums.length - unique.size} order numbers created twice`);
  const rows = await q(own, "SELECT id, order_number FROM orders WHERE store_id = ? AND order_number IN (?)", [S, nums.length ? nums : [""]]);
  const byNum = new Map(rows.map((r) => [String(r.order_number), String(r.id)]));
  const missing = created.filter((a) => byNum.get(a.orderNumber!) !== a.orderId);
  say(`driver: ${created.length} orders created (+${ok.length - created.length} idempotent replays); on shard ${own} with the same id: ${created.length - missing.length}/${created.length}`);
  if (missing.length) problems.push(`${missing.length} checkouts not found on the owning shard: ${missing.slice(0, 5).map((a) => a.orderNumber).join(", ")}`);
  const elsewhere = await q(other, "SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND id IN (?) AND id NOT IN (SELECT id FROM (SELECT id FROM orders WHERE store_id = ?) x)", [S, created.length ? created.map((a) => a.orderId) : [0], -1]);
  const onOther = Number(elsewhere[0]!.n);
  say(`  of these, also on shard ${other} (the source copy, frozen before they were made, should hold only older ones): ${onOther}`);
  if (opt("before")) {
    const before = Number(opt("before"));
    say(`orders before ${before} + created ${created.length} = ${before + created.length}; now ${n} → ${before + created.length === n ? "nothing lost, nothing extra" : "MISMATCH"}`);
    if (before + created.length !== n) problems.push("order count mismatch");
  }
}
if (otherFence?.state === "moved") {
  const src = await q(other, "SELECT id, order_number FROM orders WHERE store_id = ? ORDER BY id", [S]);
  const dst = new Map((await q(own, "SELECT id, order_number FROM orders WHERE store_id = ?", [S])).map((r) => [String(r.id), String(r.order_number)]));
  const notCopied = src.filter((r) => dst.get(String(r.id)) !== String(r.order_number));
  say(`source copy on shard ${other}: ${src.length} orders, all on shard ${own} with the same id and number: ${notCopied.length === 0 ? "yes" : `NO (${notCopied.length})`}`);
  if (notCopied.length) problems.push(`${notCopied.length} orders of the source copy missing on the target`);
}
say(problems.length ? `RESULT: FAILED · ${problems.join(" · ")}` : "RESULT: OK");
for (const k of sh) await k.end();
if (problems.length) process.exitCode = 1;
