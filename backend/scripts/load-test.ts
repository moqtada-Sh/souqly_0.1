// T01-final: drive the REAL API with the T01 traffic mix (db/t01/queries.js perRound/maxCalls), so the
// performance_schema ranking comes from the application's own statements, then hand over to
// db/t01/03_collect.js for the top 10 + EXPLAIN ANALYZE.
//
//   npm run load:test -- --dry-run                    the plan only (requests per endpoint), no DB, no HTTP
//   npm run load:test -- --reset-digests              sample → log in → TRUNCATE digests (DBA) → run
//   npm run load:test -- --no-reset                   same, without resetting the digests
//   options: --rounds 20  --concurrency 4  --merchants 40  --label app_before  --url http://127.0.0.1:4000
//
// 1. Samples real ids by primary key through the app's own pool (souqly_app), before the window starts.
// 2. Logs in (admin, one merchant per sampled store, the seeded real customers) and reads each customer's
//    order numbers: warm-up traffic, also before the window starts.
// 3. Refuses to start while the nightly backup runs (souqly_backup connected), then TRUNCATEs
//    performance_schema.events_statements_summary_by_digest as souqly_dba (only with --reset-digests).
// 4. Runs the shuffled request mix with N workers over HTTP and records status, latency and the db part
//    (Server-Timing) of every request.
// Read-only traffic: no endpoint in the mix writes (customer_login only reads; no cart/checkout).
//
// Output: evidence/t01/<label>_<stamp>/load/{requests.csv, summary.md}, statement_names.json
// Next:   cd db && T01_OUT=<that dir> node t01/03_collect.js <label>
//
// The app runs in this process (listen on a random port) with the API rate limit lifted for the run only
// (600/min per IP would throttle one load generator); the login limiter is unchanged. With --url the
// target server must be started with a high RATE_LIMIT_MAX itself.
import fs from 'node:fs';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Connection } from 'mysql2/promise';

const argv = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? String(argv[i + 1]) : def;
};
const flag = (name: string) => argv.includes(`--${name}`);
const ROUNDS = Number(opt('rounds', '20'));
const CONCURRENCY = Number(opt('concurrency', '4'));
const MERCHANTS = Number(opt('merchants', '40'));
const LABEL = opt('label', 'app_before');
const URL_ARG = opt('url', '');
const DRY = flag('dry-run');
const RESET = flag('reset-digests');
if (!DRY && RESET === flag('no-reset')) {
  console.error('Choose one: --reset-digests (start a clean measurement window) or --no-reset.');
  process.exit(2);
}
if (!/^[a-z0-9_]+$/.test(LABEL)) throw new Error('--label: lowercase letters, digits, _');

process.env.LOG_STDOUT = 'false';
if (!URL_ARG) process.env.RATE_LIMIT_MAX = '1000000';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', '..');
const DEMO_STORE_ID = 201;
const STATUSES = ['pending', 'paid', 'fulfilled', 'shipped', 'delivered'];

// ---------------------------------------------------------------- the mix (mirrors db/t01/queries.js)
interface Ctx {
  stores: { id: number; slug: string }[];
  products: { id: number; slug: string; category: string }[];
  words: string[];
  merchants: string[]; // tokens
  customers: { token: string; email: string; slug: string; orders: string[] }[];
  admin: string;
}
interface Req {
  path: string;
  method?: 'GET' | 'POST';
  token?: string;
  body?: unknown;
}
interface Endpoint {
  name: string; // T01 statement(s) it runs
  per: number; // per round
  max?: number; // cap for the whole run
  make: (c: Ctx) => Req;
}
let loginTurn = 0;
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)] as T;
const enc = encodeURIComponent;

const MIX: Endpoint[] = [
  // shopper, public
  { name: 'store_page', per: 10, make: (c) => ({ path: `/api/stores/${pick(c.stores).slug}` }) },
  {
    name: 'store_products',
    per: 10,
    make: (c) => ({
      path: `/api/stores/${pick(c.stores).slug}/products?page=${1 + Math.floor(Math.random() * 3)}`,
    }),
  },
  {
    name: 'category_products',
    per: 6,
    make: (c) => {
      const p = pick(c.products);
      return { path: `/api/stores/${p.slug}/products?category=${enc(p.category)}` };
    },
  },
  {
    name: 'product_detail',
    per: 10,
    make: (c) => {
      const p = pick(c.products);
      return { path: `/api/stores/${p.slug}/products/${p.id}` };
    },
  },
  {
    name: 'search_in_store',
    per: 5,
    make: (c) => ({ path: `/api/stores/${pick(c.stores).slug}/search?q=${enc(pick(c.words))}` }),
  },
  { name: 'search_marketplace', per: 3, make: (c) => ({ path: `/api/search?q=${enc(pick(c.words))}` }) },
  // shopper, signed in (round-robin over the customers keeps each one far below the login limiter)
  {
    name: 'customer_login',
    per: 4,
    make: (c) => {
      const u = c.customers[loginTurn++ % c.customers.length] as Ctx['customers'][number];
      return {
        path: '/api/auth/login',
        method: 'POST',
        body: { storeSlug: u.slug, email: u.email, password: DEMO_PASSWORD },
      };
    },
  },
  {
    name: 'order_history',
    per: 4,
    make: (c) => ({ path: '/api/me/orders', token: pick(c.customers).token }),
  },
  {
    name: 'order_by_number+order_items+order_payment',
    per: 4,
    make: (c) => {
      const u = pick(c.customers.filter((x) => x.orders.length));
      return { path: `/api/me/orders/${enc(pick(u.orders))}`, token: u.token };
    },
  },
  {
    name: 'recently_viewed',
    per: 1,
    max: 4,
    make: (c) => ({ path: '/api/me/recently-viewed', token: pick(c.customers).token }),
  },
  // merchant (one token per sampled store; the store comes from the token)
  {
    name: 'merchant_orders_by_status',
    per: 3,
    make: (c) => ({ path: `/api/merchant/orders?status=${pick(STATUSES)}`, token: pick(c.merchants) }),
  },
  {
    // one request runs the five blocks: kpis, daily_sales, top_products, payment_mix, low_stock
    name: 'dash_kpis+daily_sales+top_products+payment_mix+low_stock',
    per: 2,
    make: (c) => ({ path: '/api/merchant/dashboard', token: pick(c.merchants) }),
  },
  {
    name: 'merchant_customers',
    per: 1,
    make: (c) => ({ path: '/api/merchant/customers', token: pick(c.merchants) }),
  },
  {
    name: 'dash_funnel',
    per: 1,
    max: 4,
    make: (c) => ({ path: '/api/merchant/dashboard/funnel', token: pick(c.merchants) }),
  },
  // platform admin
  {
    name: 'admin_daily_gmv',
    per: 1,
    max: 6,
    make: (c) => ({ path: '/api/admin/reports/daily', token: c.admin }),
  },
  { name: 'admin_tenants', per: 1, max: 6, make: (c) => ({ path: '/api/admin/tenants', token: c.admin }) },
];
// Not driven: session_events (no endpoint, T01 parity note). dash_low_stock rides on the dashboard, so it
// runs 2 per round instead of 1 (as do top_products and payment_mix).

function buildJobs(): Endpoint[] {
  const jobs: Endpoint[] = [];
  for (const e of MIX) {
    const n = Math.min(e.per * ROUNDS, e.max ?? Infinity);
    for (let i = 0; i < n; i++) jobs.push(e);
  }
  for (let i = jobs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [jobs[i], jobs[j]] = [jobs[j] as Endpoint, jobs[i] as Endpoint];
  }
  return jobs;
}

const plan = buildJobs();
console.log(`Load test "${LABEL}": ${plan.length} requests, ${CONCURRENCY} workers, ${ROUNDS} rounds`);
for (const e of MIX)
  console.log(`  ${e.name.padEnd(58)} ${String(Math.min(e.per * ROUNDS, e.max ?? Infinity)).padStart(5)}`);
if (DRY) process.exit(0);

// ---------------------------------------------------------------- app, pool, DBA
const { config } = await import('../src/config.js');
const DEMO_PASSWORD = config.DEMO_PASSWORD;
const { getPool, closePool } = await import('../src/db/pool.js');
const { closeRedis } = await import('../src/redis.js');
const SQL_MODULES = {
  auth: await import('../src/sql/auth.js'),
  catalog: await import('../src/sql/catalog.js'),
  orders: await import('../src/sql/orders.js'),
  merchant: await import('../src/sql/merchant.js'),
  admin: await import('../src/sql/admin.js'),
  cart: await import('../src/sql/cart.js'),
  checkout: await import('../src/sql/checkout.js'),
  ops: await import('../src/sql/ops.js'),
  security: await import('../src/sql/security.js'),
};
const dbLib = createRequire(path.join(ROOT, 'db', 'lib.js'))(path.join(ROOT, 'db', 'lib.js')) as {
  connect: () => Promise<Connection>;
};

let server: Server | undefined;
let base = URL_ARG.replace(/\/$/, '');
if (!base) {
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

interface Res {
  status: number;
  ms: number;
  dbMs: number;
  code: string;
  body: unknown;
}
async function call(r: Req): Promise<Res> {
  const t0 = performance.now();
  try {
    const res = await fetch(base + r.path, {
      method: r.method ?? 'GET',
      headers: {
        ...(r.token ? { Authorization: `Bearer ${r.token}` } : {}),
        ...(r.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: r.body ? JSON.stringify(r.body) : undefined,
      signal: AbortSignal.timeout(180_000),
    });
    const text = await res.text();
    const ms = performance.now() - t0;
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    const dbMs = Number(/db;dur=([\d.]+)/.exec(res.headers.get('server-timing') ?? '')?.[1] ?? NaN);
    const code = res.ok
      ? ''
      : String((body as { error?: { code?: string } } | null)?.error?.code ?? res.status);
    return { status: res.status, ms, dbMs, code, body };
  } catch (e) {
    return { status: 0, ms: performance.now() - t0, dbMs: NaN, code: (e as Error).name, body: null };
  }
}

async function login(pathname: string, body: object): Promise<string> {
  const r = await call({ path: pathname, method: 'POST', body });
  const token = (r.body as { token?: string } | null)?.token;
  if (r.status !== 200 || !token) throw new Error(`login ${pathname} failed: ${r.status} ${r.code}`);
  return token;
}

async function inBatches<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

const stampNow = () => new Date().toISOString().replace(/:/g, '-').replace(/\..+/, '');
const pct = (xs: number[], p: number) => {
  const a = xs.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  return a.length ? (a[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)] as number) : NaN;
};
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '');

let exitCode = 0;
try {
  // ---- 1. samples (before the window) ----
  const pool = getPool();
  type Row = Record<string, unknown>;
  const q = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args))[0] as Row[];
  const stores = (await q('SELECT id, slug FROM stores WHERE id <> ? ORDER BY id', [DEMO_STORE_ID])).map(
    (r) => ({
      id: Number(r.id),
      slug: String(r.slug),
    }),
  );
  const slugOf = new Map(stores.map((s) => [s.id, s.slug]));
  const [[range]] = [await q('SELECT MIN(id) AS lo, MAX(id) AS hi FROM products')];
  const lo = Number(range?.lo);
  const hi = Number(range?.hi);
  const products: Ctx['products'] = [];
  const titles: string[] = [];
  while (products.length < 60) {
    const id = lo + Math.floor(Math.random() * (hi - lo + 1));
    const [p] = await q(
      'SELECT id, store_id, category, title FROM products WHERE id >= ? AND is_active = 1 ORDER BY id LIMIT 1',
      [id],
    );
    const slug = p ? slugOf.get(Number(p.store_id)) : undefined;
    if (p && slug) {
      products.push({ id: Number(p.id), slug, category: String(p.category) });
      titles.push(String(p.title));
    }
  }
  const words = [
    ...new Set(titles.flatMap((t) => t.toLowerCase().split(/[^a-z]+/)).filter((w) => w.length >= 4)),
  ].slice(0, 40);
  const users = await q(
    `SELECT u.email, s.slug FROM users u JOIN stores s ON s.id = u.store_id
      WHERE u.role = 'customer' AND u.store_id <> ? ORDER BY u.id LIMIT 100`,
    [DEMO_STORE_ID],
  );
  const merchantStores = [...stores].sort(() => Math.random() - 0.5).slice(0, MERCHANTS);
  console.log(
    `\nSampled: stores=${stores.length} products=${products.length} words=${words.length} ` +
      `customers=${users.length} merchant stores=${merchantStores.length}`,
  );

  // ---- 2. logins + order numbers (warm-up, before the window) ----
  const admin = await login('/api/auth/admin/login', { email: 'admin@souqly.test', password: DEMO_PASSWORD });
  const merchants = await inBatches(merchantStores, 8, (s) =>
    login('/api/auth/login', {
      storeSlug: s.slug,
      email: `merchant${s.id}@souqly.test`,
      password: DEMO_PASSWORD,
    }),
  );
  const customers = await inBatches(users, 8, async (u) => {
    const slug = String(u.slug);
    const email = String(u.email);
    const token = await login('/api/auth/login', { storeSlug: slug, email, password: DEMO_PASSWORD });
    const r = await call({ path: '/api/me/orders', token });
    const orders = ((r.body as { orders?: { order_number: string }[] } | null)?.orders ?? []).map(
      (o) => o.order_number,
    );
    return { token, email, slug, orders };
  });
  if (!customers.some((c) => c.orders.length)) throw new Error('no seeded customer has orders');
  const ctx: Ctx = { stores, products, words, merchants, customers, admin };
  console.log(`Logged in: admin, ${merchants.length} merchants, ${customers.length} customers`);

  // ---- 3. measurement window ----
  const dba = await dbLib.connect();
  try {
    const [[bk]] = (await dba.query(
      "SELECT COUNT(*) AS n FROM information_schema.processlist WHERE user = 'souqly_backup'",
    )) as unknown as [Row[]];
    if (Number(bk?.n) > 0)
      throw new Error('the backup user is connected (nightly dump running): try again later');
    if (RESET) {
      await dba.query('TRUNCATE TABLE performance_schema.events_statements_summary_by_digest');
      console.log('performance_schema digests reset: measurement window starts now.');
    }
  } finally {
    await dba.end();
  }

  // ---- 4. run ----
  const jobs = buildJobs();
  const total = jobs.length;
  const log: { name: string; path: string; status: number; ms: number; dbMs: number; code: string }[] = [];
  const started = new Date();
  async function worker() {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const r = job.make(ctx);
      const res = await call(r);
      log.push({
        name: job.name,
        path: r.path,
        status: res.status,
        ms: res.ms,
        dbMs: res.dbMs,
        code: res.code,
      });
      if (res.ms > 2000 || res.code) {
        console.log(`  ${job.name.padEnd(44)} ${res.ms.toFixed(0).padStart(7)} ms ${res.status} ${res.code}`);
      }
      if (log.length % 100 === 0) console.log(`  … ${log.length}/${total}`);
    }
  }
  console.log(`Running ${total} requests, ${CONCURRENCY} workers …`);
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const finished = new Date();

  // ---- 5. evidence ----
  const outDir = path.join(ROOT, 'evidence', 't01', `${LABEL}_${stampNow()}`);
  fs.mkdirSync(path.join(outDir, 'load'), { recursive: true });
  const csv = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  fs.writeFileSync(
    path.join(outDir, 'load', 'requests.csv'),
    'endpoint,path,status,ms,db_ms,error\n' +
      log.map((r) => [r.name, r.path, r.status, f1(r.ms), f1(r.dbMs), r.code].map(csv).join(',')).join('\n') +
      '\n',
  );
  const groups = MIX.map((e) => {
    const rs = log.filter((r) => r.name === e.name);
    const ms = rs.map((r) => r.ms);
    const db = rs.map((r) => r.dbMs);
    return {
      endpoint: e.name,
      calls: rs.length,
      errors: rs.filter((r) => r.code).length,
      p50: pct(ms, 50),
      p95: pct(ms, 95),
      max: Math.max(...ms),
      db_p50: pct(db, 50),
      db_p95: pct(db, 95),
      total_s: ms.reduce((a, b) => a + b, 0) / 1000,
    };
  }).sort((a, b) => b.total_s - a.total_s);
  const errs = [...new Set(log.filter((r) => r.code).map((r) => `${r.name}: ${r.status} ${r.code}`))];
  const md =
    `# T01-final load test (${LABEL})\n\n` +
    `Real API (${URL_ARG ? URL_ARG : 'in-process app, random port'}), mix = db/t01/queries.js perRound/maxCalls, ` +
    `${ROUNDS} rounds, ${CONCURRENCY} workers, ${log.length} requests.\n` +
    `Window: ${started.toISOString()} → ${finished.toISOString()} ` +
    `(${((finished.getTime() - started.getTime()) / 1000).toFixed(0)} s). Digests reset: ${RESET ? 'yes' : 'no'}.\n` +
    `Sampled: ${stores.length} stores, ${products.length} products, ${words.length} search words; ` +
    `${merchants.length} merchant tokens, ${customers.length} customer tokens.\n\n` +
    `Client-side latency (ms) per endpoint, sorted by total time; db = Server-Timing db part.\n\n` +
    '| endpoint (T01 statements) | calls | errors | p50 | p95 | max | db p50 | db p95 | total s |\n' +
    '|---|---|---|---|---|---|---|---|---|\n' +
    groups
      .map(
        (g) =>
          `| ${g.endpoint} | ${g.calls} | ${g.errors} | ${f1(g.p50)} | ${f1(g.p95)} | ${f1(g.max)} | ` +
          `${f1(g.db_p50)} | ${f1(g.db_p95)} | ${g.total_s.toFixed(1)} |`,
      )
      .join('\n') +
    `\n\nErrors: ${errs.length ? errs.join('; ') : 'none'}\n`;
  fs.writeFileSync(path.join(outDir, 'load', 'summary.md'), md);

  // Name every app statement for the collector (it matches QUERY_SAMPLE_TEXT against each full statement).
  const names: { name: string; sql: string }[] = [];
  for (const [mod, exp] of Object.entries(SQL_MODULES)) {
    for (const [k, v] of Object.entries(exp)) {
      if (typeof v === 'string' && /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\b/i.test(v)) {
        names.push({ name: `${mod}.${k}`, sql: v });
      }
    }
  }
  fs.writeFileSync(path.join(outDir, 'statement_names.json'), JSON.stringify(names, null, 2) + '\n');

  console.log('\n' + md);
  console.log(`Evidence: ${path.relative(ROOT, outDir)}`);
  console.log(
    `Next (from db/):  T01_OUT=${path.relative(path.join(ROOT, 'db'), outDir)} node t01/03_collect.js ${LABEL}`,
  );
  if (errs.length) exitCode = 1;
} catch (e) {
  console.error(e);
  exitCode = 1;
} finally {
  server?.close();
  await closePool();
  await closeRedis();
}
process.exit(exitCode);
