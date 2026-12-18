// T04 demo: the checkout transaction, live on the DEMO store (id 201).
//   1. a committed checkout          → rows appear in 5 tables, stock goes down
//   2. a forced payment failure      → the order existed inside the transaction, then ROLLBACK: 0 rows, stock unchanged
//   3. the same Idempotency-Key again → the first order is returned, nothing is written twice
// Prints row counts before/after each step and writes evidence/t04/demo_<time>.txt. Run from backend/:
//   npm run demo:t04            (removes its rows at the end: the demo store is left as it was)
//   npm run demo:t04 -- --keep  (keeps the committed order, e.g. to show it in the shopper UI)
import fs from "node:fs";
import path from "node:path";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

process.env.LOG_STDOUT = "false";
const B = "../../backend";
const { closePool, getPool } = await import(`${B}/src/db/pool.js`);
const { addLogSink } = await import(`${B}/src/lib/logger.js`);
const { AppError } = await import(`${B}/src/lib/errors.js`);
const { trustedStoreId } = await import(`${B}/src/lib/tenant.js`);
const { checkout } = await import(
  `${B}/src/modules/checkout/checkout.service.js`
);
const demo = await import(`${B}/scripts/lib/demo-writes.js`);
const { logger } = await import(`${B}/src/lib/logger.js`);

const keep = process.argv.includes("--keep");
const out: string[] = [];
const say = (s = "") => {
  console.log(s);
  out.push(s);
};

// Transaction log lines (tx retries, payment_declined, checkout_committed, replay) go into the evidence too.
const txLog: string[] = [];
addLogSink(
  new Writable({
    write(chunk: Buffer, _e, cb) {
      for (const raw of chunk.toString("utf8").split("\n")) {
        if (!raw.trim()) continue;
        const l = JSON.parse(raw) as { event?: string; msg?: string };
        if (l.event) txLog.push(`  log: ${l.event} ${JSON.stringify(l)}`);
      }
      cb();
    },
  }),
  "info",
);

const [[shopper]] = (await getPool().query(
  "SELECT u.id, u.customer_id, s.tenant_id FROM users u JOIN stores s ON s.id = u.store_id WHERE u.store_id = ? AND u.email = 'shopper4@demo.souqly.test'",
  [demo.DEMO_STORE_ID],
)) as [{ id: number; customer_id: number; tenant_id: number }[]];
if (!shopper)
  throw new Error(
    "demo shopper4 not found: run the seed (db/schema/seed_users.ts)",
  );
const [products] = (await getPool().query(
  "SELECT id, sku, price FROM products WHERE store_id = ? AND sku IN ('DEMO-0001','DEMO-0002','DEMO-0003') ORDER BY sku",
  [demo.DEMO_STORE_ID],
)) as [{ id: number; sku: string; price: string }[]];
const [p1, p2, p3] = products;
if (!p1 || !p2 || !p3) throw new Error("demo products missing");

const t = {
  storeId: trustedStoreId(demo.DEMO_STORE_ID),
  tenantId: shopper.tenant_id,
};
const base = {
  t,
  userId: shopper.id,
  customerId: shopper.customer_id,
  device: "desktop" as const,
  sessionId: "t04demo".padEnd(32, "0"),
  log: logger.child({ script: "t04-demo" }),
};
const snap = await demo.snapshotDemo();

async function state(label: string) {
  const c = await demo.demoCounts(snap);
  const s = await Promise.all([p1, p2, p3].map((p) => demo.stockOf(p.id)));
  say(
    `  ${label.padEnd(26)} orders ${c.orders}  order_items ${c.order_items}  payments ${c.payments}  events ${c.events}  idempotency_keys ${c.idempotency_keys}  | stock ${p1.sku}=${s[0]} ${p2.sku}=${s[1]} ${p3.sku}=${s[2]}`,
  );
}
const flushLog = () => {
  for (const l of txLog.splice(0)) say(l);
};

say(
  `# T04 checkout transaction demo — ${new Date().toISOString()} — demo store ${demo.DEMO_STORE_ID}`,
);
say(
  "Isolation READ COMMITTED; products locked FOR UPDATE in ascending id; rows counted since the start of this run.",
);
say();
await state("start");

say();
say(
  `## 1. committed checkout: 2 × ${p1.sku} (${p1.price}) + 1 × ${p2.sku} (${p2.price}), card`,
);
const key1 = `t04-demo-${Date.now()}`;
const ok = await checkout({
  ...base,
  idemKey: key1,
  request: {
    shipping: { city: "Jenin", country: "PS" },
    payment: { provider: "card" },
  },
  lines: new Map([
    [p1.id, 2],
    [p2.id, 1],
  ]),
});
say(
  `  → ${String(ok.order.order_number)} status=${String(ok.order.status)} subtotal=${String(ok.order.subtotal)} shipping=${String(ok.order.shipping_fee)} total=${String(ok.order.total)}`,
);
flushLog();
await state("after COMMIT");

say();
say(
  `## 2. forced failure: 1 × ${p3.sku}, card declined (simulated) after the order was written`,
);
try {
  await checkout({
    ...base,
    idemKey: `t04-demo-fail-${Date.now()}`,
    request: {
      shipping: { city: "Jenin", country: "PS" },
      payment: { provider: "card", simulate: "decline" },
    },
    lines: new Map([[p3.id, 1]]),
  });
  say("  !! expected a payment failure");
} catch (err) {
  if (!(err instanceof AppError)) throw err;
  say(`  → ${err.status} ${err.code}: ${err.message}`);
}
flushLog();
await state("after ROLLBACK");
say(
  "  (the payment_declined line names the order number that existed inside the transaction; it is gone)",
);

say();
say("## 3. same Idempotency-Key as step 1 again");
const again = await checkout({
  ...base,
  idemKey: key1,
  request: {
    shipping: { city: "Jenin", country: "PS" },
    payment: { provider: "card" },
  },
  lines: new Map([[p1.id, 5]]),
});
say(
  `  → replayed=${String(again.replayed)} ${String(again.order.order_number)} (same order id: ${String(again.order.id === ok.order.id)})`,
);
flushLog();
await state("after replay");

if (!keep) {
  await demo.restoreDemo(snap);
  say();
  say(
    "cleanup: rows of this run removed, stock and order sequence restored (run with --keep to keep the order)",
  );
  await state("end");
}

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const dir = path.join(root, "evidence", "t04");
fs.mkdirSync(dir, { recursive: true });
const file = path.join(
  dir,
  `demo_${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.txt`,
);
fs.writeFileSync(file, `${out.join("\n")}\n`);
console.log(`\nwritten: ${path.relative(root, file)}`);
await closePool();
