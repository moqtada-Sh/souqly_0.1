// X1 checkout driver: real HTTP checkouts on the demo store while a move runs, to measure the write downtime from
// OUTSIDE the mover (docs/sharding.md §10). Each worker is one demo shopper: add 1 item, POST /api/checkout with an
// Idempotency-Key; on 503 it waits Retry-After (or 1 s if missing) and retries with the SAME key and cart, so a
// retry can never make a second order.
//   (from backend/) npx tsx ../db/x1/drive.mts --api http://127.0.0.1:4100 --seconds 60 [--workers 3] [--pause-ms 1000] [--tag rehearsal]
// Writes evidence/x1/drive_<stamp>[_tag].json (every attempt) and .md (summary). Demo store 201 only.
// The shopper password is DEMO_PASSWORD from backend/.env (read, never printed).
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (k: string, d?: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1]! : d; };
const API = opt("api", "http://127.0.0.1:4000")!;
const SECONDS = Number(opt("seconds", "60"));
const WORKERS = Number(opt("workers", "3"));
const TAG = opt("tag");
// between a worker's checkouts: keeps the demo stock (100 each) enough, and 3 workers x 2 requests under the API's
// 600 requests/min per IP (RATE_LIMIT_MAX)
const PAUSE_MS = Number(opt("pause-ms", "1000"));
const be = Object.fromEntries(fs.readFileSync(path.join(ROOT, "backend/.env"), "utf8").split(/\r?\n/)
  .filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
if (!be.DEMO_PASSWORD) { console.error("DEMO_PASSWORD missing in backend/.env"); process.exit(2); }

interface Attempt { worker: number; key: string; t: string; ms: number; status: number; code?: string; retryAfter?: string; orderNumber?: string; orderId?: string; replayed?: string }
const attempts: Attempt[] = [];
const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
  const t0 = performance.now();
  const r = await fetch(`${API}${p}`, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  const j = (await r.json().catch(() => ({}))) as any;
  return { r, j, ms: performance.now() - t0 };
};

async function worker(w: number, until: number) {
  const login = await call("POST", "/api/auth/login", { storeSlug: "souqly-demo-store", email: `shopper${w}@demo.souqly.test`, password: be.DEMO_PASSWORD });
  if (login.r.status !== 200) throw new Error(`login shopper${w}: ${login.r.status}`);
  const auth = { Authorization: `Bearer ${login.j.token}` };
  const prods = await call("GET", "/api/stores/souqly-demo-store/products", undefined, auth);
  // the plentiful demo products (the T04 demo keeps a sold-out and a last-units item on purpose)
  const list = ((prods.j.products ?? []) as { id: number; stock_qty: number }[]).filter((p) => p.stock_qty >= 50);
  if (!list.length) throw new Error(`no product for shopper${w}: ${prods.r.status}`);
  // start from an empty cart (a cart left by an earlier run may hold a sold-out item)
  const cart = await call("GET", "/api/cart", undefined, auth);
  for (const it of (cart.j.cart?.lines ?? []) as { productId?: number; product_id?: number; id?: number }[]) {
    await call("DELETE", `/api/cart/items/${it.productId ?? it.product_id ?? it.id}`, undefined, auth);
  }
  let n = 0;
  while (Date.now() < until) {
    const productId = list[(w + n) % list.length]!.id; // rotate over the stocked products
    const key = `x1-drive-${w}-${Date.now()}-${n++}`;
    // the cart change is a write too (its add_to_cart event row): retried on 503 like the checkout. PATCH qty=1 is
    // idempotent; a POST "add 1" retried after a 503 can add the item twice (the Redis cart changes before the event
    // row is refused: found in the rehearsal, docs/sharding.md §10)
    for (;;) {
      const a = await call("PATCH", `/api/cart/items/${productId}`, { qty: 1 }, auth);
      if (a.r.status === 201 || a.r.status === 200) break;
      if (a.r.status !== 503) throw new Error(`cart add: ${a.r.status} ${JSON.stringify(a.j)}`);
      attempts.push({ worker: w, key: `${key}-cart`, t: new Date().toISOString(), ms: a.ms, status: 503, code: a.j?.error?.code, retryAfter: a.r.headers.get("retry-after") ?? undefined });
      await new Promise((r) => setTimeout(r, 1000 * Number(a.r.headers.get("retry-after") ?? 1)));
    }
    for (;;) {
      const c = await call("POST", "/api/checkout", { shipping: { city: "Jenin", country: "PS" }, payment: { provider: "card" } }, { ...auth, "Idempotency-Key": key });
      const at: Attempt = { worker: w, key, t: new Date().toISOString(), ms: c.ms, status: c.r.status, code: c.j?.error?.code,
        retryAfter: c.r.headers.get("retry-after") ?? undefined, orderNumber: c.j?.order?.order_number, orderId: c.j?.order?.id != null ? String(c.j.order.id) : undefined,
        replayed: c.r.headers.get("idempotent-replayed") ?? undefined };
      attempts.push(at);
      if (c.r.status === 201 || c.r.status === 200) break;
      if (c.r.status !== 503) throw new Error(`checkout: ${c.r.status} ${JSON.stringify(c.j)}`);
      await new Promise((r) => setTimeout(r, 1000 * Number(at.retryAfter ?? 1)));
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
}

const start = Date.now();
await Promise.all(Array.from({ length: WORKERS }, (_, i) => worker(i + 1, start + SECONDS * 1000)));

// ---- summary ----
const ok = attempts.filter((a) => a.status === 201 || a.status === 200);
const fail503 = attempts.filter((a) => a.status === 503);
const numbers = ok.map((a) => a.orderNumber!);
const dup = numbers.filter((x, i) => numbers.indexOf(x) !== i);
const okTimes = ok.map((a) => Date.parse(a.t)).sort((a, b) => a - b);
let gap = 0, gapAt = "";
for (let i = 1; i < okTimes.length; i++) if (okTimes[i]! - okTimes[i - 1]! > gap) { gap = okTimes[i]! - okTimes[i - 1]!; gapAt = new Date(okTimes[i - 1]!).toISOString(); }
const first503 = fail503[0]?.t, last503 = fail503.at(-1)?.t;
const firstOkAfter = last503 ? ok.find((a) => a.t > last503) : undefined;
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)] ?? 0;
const lines = [
  `# X1 checkout driver · ${new Date(start).toISOString()} · ${API}${TAG ? ` · ${TAG}` : ""}`,
  "",
  `${WORKERS} shoppers of store 201, ${SECONDS} s. Every checkout retried with the same Idempotency-Key after a 503.`,
  "",
  `- checkouts that succeeded: ${ok.length} (orders ${numbers[0] ?? "-"} … ${numbers.at(-1) ?? "-"}), duplicates among them: ${dup.length}`,
  `- 503 answers: ${fail503.length} (codes: ${[...new Set(fail503.map((a) => a.code))].join(", ") || "-"}; Retry-After present on ${fail503.filter((a) => a.retryAfter).length}/${fail503.length})`,
  `- first 503 ${first503 ?? "-"}, last 503 ${last503 ?? "-"}, first success after it ${firstOkAfter?.t ?? "-"} (${firstOkAfter?.orderNumber ?? "-"})`,
  `- longest time without a successful checkout (any shopper): ${gap} ms, from ${gapAt || "-"}`,
  `- checkout latency (successes): p50 ${pct(ok.map((a) => a.ms), 50).toFixed(0)} ms, p95 ${pct(ok.map((a) => a.ms), 95).toFixed(0)} ms, max ${Math.max(0, ...ok.map((a) => a.ms)).toFixed(0)} ms`,
];
const stamp = new Date(start).toISOString().replace(/\..*/, "").replace(/:/g, "-");
const base = path.join(ROOT, `evidence/x1/drive_${stamp}${TAG ? `_${TAG}` : ""}`);
fs.writeFileSync(`${base}.json`, JSON.stringify({ api: API, workers: WORKERS, seconds: SECONDS, attempts }, null, 1));
fs.writeFileSync(`${base}.md`, lines.join("\n") + "\n");
console.log(lines.join("\n"));
console.log(`evidence: ${path.relative(ROOT, base)}.md/.json`);
