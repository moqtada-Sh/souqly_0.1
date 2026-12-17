// Login latency: 20 logins (20 different merchants, so the per-email limiter is not involved), after
// one warm-up login. Also measures the two parts that dominate: one DB round trip through the SSH
// tunnel, and one bcrypt comparison at BCRYPT_COST. Writes evidence/perf/login_<timestamp>.txt.
//   npm run measure:login
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.LOG_STDOUT = 'false';
const bcrypt = (await import('bcrypt')).default;
const request = (await import('supertest')).default;
const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { closePool, getPool } = await import('../src/db/pool.js');

const N = 20;
const pct = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)] ?? 0;
const fmt = (x: number) => x.toFixed(1).padStart(7);

const app = createApp();
const password = config.DEMO_PASSWORD ?? '';
const slugs = (
  await getPool().query('SELECT id, slug FROM stores WHERE id BETWEEN 1 AND ? ORDER BY id', [N + 1])
)[0] as {
  id: number;
  slug: string;
}[];
const loginOf = (s: { id: number; slug: string }) =>
  request(app)
    .post('/api/auth/login')
    .send({ storeSlug: s.slug, email: `merchant${s.id}@souqly.test`, password });

const warm = slugs[N];
if (!warm || (await loginOf(warm)).status !== 200) throw new Error('warm-up login failed');

const times: number[] = [];
for (const s of slugs.slice(0, N)) {
  const t0 = performance.now();
  const r = await loginOf(s);
  times.push(performance.now() - t0);
  if (r.status !== 200) throw new Error(`login merchant${s.id} → ${r.status}`);
}

const rtt: number[] = [];
for (let i = 0; i < 10; i++) {
  const t0 = performance.now();
  await getPool().query('SELECT 1');
  rtt.push(performance.now() - t0);
}
const hash = await bcrypt.hash('measure-only-1', config.BCRYPT_COST);
const bc: number[] = [];
for (let i = 0; i < 10; i++) {
  const t0 = performance.now();
  await bcrypt.compare('measure-only-1', hash);
  bc.push(performance.now() - t0);
}

const lines = [
  `# Login latency — ${new Date().toISOString()}`,
  `${N} logins (POST /api/auth/login, merchants of stores 1..${N}), in-process, through the SSH tunnel`,
  '',
  `                    p50      p95      max   (ms)`,
  `login           ${fmt(pct(times, 50))}  ${fmt(pct(times, 95))}  ${fmt(Math.max(...times))}`,
  `DB round trip   ${fmt(pct(rtt, 50))}  ${fmt(pct(rtt, 95))}  ${fmt(Math.max(...rtt))}   (SELECT 1)`,
  `bcrypt cost ${config.BCRYPT_COST}  ${fmt(pct(bc, 50))}  ${fmt(pct(bc, 95))}  ${fmt(Math.max(...bc))}   (one compare)`,
  '',
  `login = 1 statement (store + user in one query) + 1 bcrypt compare + JWT sign.`,
  `Floor on this link ≈ RTT + bcrypt = ${(pct(rtt, 50) + pct(bc, 50)).toFixed(0)} ms; target p95 < 150 ms.`,
];
console.log(lines.join('\n'));
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, '..', '..', 'evidence', 'perf');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `login_${new Date().toISOString().replace(/:/g, '-').replace(/\..+/, '')}.txt`);
fs.writeFileSync(file, lines.join('\n') + '\n');
console.log(`\nevidence: ${path.relative(path.resolve(here, '..', '..'), file)}`);
await closePool();
