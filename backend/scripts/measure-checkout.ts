// Checkout latency on the DEMO store (target p95 < 1 s): N checkouts of a 3-line cart through the real API
// (Redis cart + POST /api/checkout), one after another, after one warm-up. Reports p50/p95/max of the
// checkout request and of its db part (Server-Timing). Removes every row it wrote at the end
// (scripts/lib/demo-writes.ts). Writes evidence/perf/checkout_<timestamp>.txt.
//   npm run measure:checkout            (N = 20)
//   npm run measure:checkout -- 50
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.LOG_STDOUT = 'false';
const request = (await import('supertest')).default;
const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { closePool, getPool } = await import('../src/db/pool.js');
const { closeRedis } = await import('../src/redis.js');
const demo = await import('./lib/demo-writes.js');

const N = Number(process.argv[2] ?? 20);
const pct = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)] ?? 0;
const fmt = (x: number) => x.toFixed(1).padStart(8);
const dbOf = (h: string | undefined) => Number(/db;dur=([\d.]+)/.exec(h ?? '')?.[1] ?? NaN);

const app = createApp();
const snap = await demo.snapshotDemo();
const lines: string[] = [];
const say = (s = '') => {
  console.log(s);
  lines.push(s);
};

try {
  const login = await request(app).post('/api/auth/login').send({
    storeSlug: 'souqly-demo-store',
    email: 'shopper3@demo.souqly.test',
    password: config.DEMO_PASSWORD,
  });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  const auth = { Authorization: `Bearer ${String(login.body.token)}` };
  const [rows] = await getPool().query(
    "SELECT id FROM products WHERE store_id = ? AND sku IN ('DEMO-0001','DEMO-0002','DEMO-0003')",
    [demo.DEMO_STORE_ID],
  );
  const products = rows as { id: number }[];

  const once = async (i: number) => {
    for (const p of products) {
      const r = await request(app).post('/api/cart/items').set(auth).send({ productId: p.id, qty: 1 });
      if (r.status !== 201) throw new Error(`cart add failed: ${r.status}`);
    }
    const t0 = performance.now();
    const r = await request(app)
      .post('/api/checkout')
      .set(auth)
      .set('Idempotency-Key', `measure-${Date.now()}-${i}`)
      .send({ shipping: { city: 'Jenin', country: 'PS' }, payment: { provider: 'card' } });
    const ms = performance.now() - t0;
    if (r.status !== 201) throw new Error(`checkout ${i} failed: ${r.status} ${JSON.stringify(r.body)}`);
    return { ms, db: dbOf(r.headers['server-timing'] as string | undefined) };
  };

  await once(0); // warm-up: pool connections, Redis connection
  const runs: { ms: number; db: number }[] = [];
  for (let i = 1; i <= N; i++) runs.push(await once(i));

  const ms = runs.map((r) => r.ms);
  const db = runs.map((r) => r.db);
  say(
    `# Checkout latency — ${new Date().toISOString()} — demo store ${demo.DEMO_STORE_ID}, ${N} checkouts (3 lines, card)`,
  );
  say(
    'Client → API in process (supertest) → MySQL through the SSH tunnel; 5 database round trips per checkout.',
  );
  say();
  say('              p50       p95       max   (ms)');
  say(`request  ${fmt(pct(ms, 50))}  ${fmt(pct(ms, 95))}  ${fmt(Math.max(...ms))}`);
  say(`db part  ${fmt(pct(db, 50))}  ${fmt(pct(db, 95))}  ${fmt(Math.max(...db))}`);
  say();
  say(`target p95 < 1000 ms: ${pct(ms, 95) < 1000 ? 'MET' : 'NOT MET'}`);
} finally {
  await demo.restoreDemo(snap);
  say(`cleanup: ${JSON.stringify(await demo.demoCounts(snap))} rows left in the demo store`);
  await closeRedis();
  await closePool();
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.join(root, 'evidence', 'perf');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `checkout_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.txt`);
fs.writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`written: ${path.relative(root, file)}`);
