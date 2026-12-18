// F3 read-only suite (merchant area). Every request that is not a GET is aborted at the browser: no price, stock,
// status or product change. The only POSTs are the two sign-ins, made from Node (login writes nothing):
// merchant201 (the demo store, with the real fulfilled order) and merchant1 (store 1, the store with the most
// buyers: 30K active customers in the window), both with the demo password from frontend/.env.local.
//  → evidence/frontend/screenshots/f3/<page>/<lang>-<theme>-<viewport>.png and evidence/frontend/timings-f3.md
import { expect, request, test, type Browser, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../evidence/frontend');
const SHOTS = join(ROOT, 'screenshots/f3');
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } } as const;

function envLocal(): Record<string, string> {
  const p = resolve(HERE, '../.env.local');
  if (!existsSync(p)) return {};
  return Object.fromEntries(
    readFileSync(p, 'utf8')
      .split(/\r?\n/)
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
}
const ENV = { ...envLocal(), ...process.env } as Record<string, string | undefined>;
const API = ENV.SOUQLY_API ?? 'http://localhost:4000';

type Session = { token: string; expiresAt: string; user: unknown };
const S: Record<'demo' | 'big', Session> = {} as never;
let demoOrderId = 0;

test.beforeAll(async () => {
  test.skip(!ENV.DEMO_MERCHANT_PASSWORD, 'DEMO_MERCHANT_* not set in frontend/.env.local');
  const api = await request.newContext({ baseURL: API });
  const stores = (await (await api.get('/api/stores')).json()) as { stores: { id: number; slug: string }[] };
  const big = stores.stores.find((s) => s.id === 1)!;
  for (const [k, slug, id] of [['demo', 'souqly-demo-store', 201], ['big', big.slug, 1]] as const) {
    const r = await api.post('/api/auth/login', { data: { storeSlug: slug, email: `merchant${id}@souqly.test`, password: ENV.DEMO_MERCHANT_PASSWORD } });
    expect(r.status(), `merchant${id} sign-in`).toBe(200);
    const j = (await r.json()) as Session;
    S[k] = { token: j.token, expiresAt: j.expiresAt, user: j.user };
  }
  const o = (await (await api.get('/api/merchant/orders', { headers: { Authorization: `Bearer ${S.demo.token}` } })).json()) as { orders: { id: number }[] };
  demoOrderId = o.orders[0]!.id;
  await api.dispose();
});

async function context(browser: Browser, who: 'demo' | 'big', lang: string, theme: 'light' | 'dark', vp: keyof typeof VIEWPORTS, hud = false) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: theme, locale: lang === 'ar' ? 'ar' : 'en-US', reducedMotion: 'reduce' });
  await ctx.addInitScript(
    ([l, t, h, s]) => {
      localStorage.setItem('souqly.lang', l!);
      localStorage.setItem('souqly.theme', t!);
      localStorage.setItem('souqly.hud', h!);
      sessionStorage.setItem('souqly.session', s!);
    },
    [lang, theme, hud ? '1' : '0', JSON.stringify(S[who])],
  );
  await ctx.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  return ctx;
}
async function settle(page: Page, ready: string) {
  await expect(page.locator(ready).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(0);
}
const DASH_READY = '[data-block="funnel-loaded"]';
const pages = () => [
  { name: 'dashboard', who: 'demo' as const, path: '/merchant', ready: DASH_READY },
  { name: 'dashboard-store1', who: 'big' as const, path: '/merchant', ready: DASH_READY },
  { name: 'products', who: 'demo' as const, path: '/merchant/products', ready: 'main tr[data-product]' },
  { name: 'products-store1-low', who: 'big' as const, path: '/merchant/products?low=1', ready: 'main tr[data-product]' },
  { name: 'orders', who: 'demo' as const, path: '/merchant/orders', ready: 'main tr[data-order]' },
  { name: 'order-sheet', who: 'demo' as const, path: `/merchant/orders?order=${demoOrderId}`, ready: '[role=dialog] [data-transition]' },
  { name: 'orders-store1', who: 'big' as const, path: '/merchant/orders?status=paid', ready: 'main tr[data-order]' },
  { name: 'customers-store1', who: 'big' as const, path: '/merchant/customers', ready: 'main [role=row][aria-rowindex]' },
];

for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']] as const)
  for (const vp of ['desktop', 'mobile'] as const) {
    const file = `${lang}-${theme}-${vp}`;
    test(`merchant pages ${file}`, async ({ browser }) => {
      test.setTimeout(300_000);
      for (const p of pages()) {
        const ctx = await context(browser, p.who, lang, theme, vp);
        const page = await ctx.newPage();
        await page.goto(p.path);
        await settle(page, p.ready);
        mkdirSync(join(SHOTS, p.name), { recursive: true });
        // customers is a virtual list: a full-page shot would show the empty space reserved for unrendered rows.
        await page.screenshot({ path: join(SHOTS, p.name, `${file}.png`), fullPage: !p.name.includes('sheet') && !p.name.startsWith('customers') });
        await ctx.close();
      }
    });
  }

test('new product sheet (opened, not submitted) and the dashboard with the HUD', async ({ browser }) => {
  const ctx = await context(browser, 'demo', 'en', 'light', 'desktop', true);
  const page = await ctx.newPage();
  await page.goto('/merchant/products');
  await settle(page, 'main tr[data-product]');
  await page.getByRole('button', { name: 'New product' }).click();
  await expect(page.locator('[role=dialog] form')).toBeVisible();
  await page.locator('[role=dialog] form button[type=submit]').click(); // client validation only: the form is empty
  await expect(page.locator('[role=dialog] [aria-invalid=true]').first()).toBeVisible();
  mkdirSync(join(SHOTS, 'product-new'), { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'product-new', 'en-light-desktop.png') });
  await ctx.close();
  const big = await context(browser, 'big', 'en', 'light', 'desktop', true);
  const p2 = await big.newPage();
  await p2.goto('/merchant');
  await settle(p2, DASH_READY);
  mkdirSync(join(SHOTS, 'hud'), { recursive: true });
  await p2.screenshot({ path: join(SHOTS, 'hud', 'dashboard-store1-en-light-desktop.png') });
  await big.close();
});

// ---- timings ----
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const dur = (h: string | undefined, name: string) => {
  const m = h ? new RegExp(`${name};dur=([\\d.]+)`).exec(h) : null;
  return m ? Number(m[1]) : undefined;
};

test('timings: median of 5 loads per page (real API)', async ({ browser }) => {
  test.setTimeout(600_000);
  const list = [
    { name: 'dashboard (store 201)', who: 'demo' as const, path: '/merchant', ready: DASH_READY, target: 2000, main: '/merchant/dashboard' },
    { name: 'dashboard (store 1)', who: 'big' as const, path: '/merchant', ready: DASH_READY, target: 2000, main: '/merchant/dashboard' },
    { name: 'products (store 201)', who: 'demo' as const, path: '/merchant/products', ready: 'main tr[data-product]', target: 1000 },
    { name: 'products (store 1)', who: 'big' as const, path: '/merchant/products', ready: 'main tr[data-product]', target: 1000 },
    { name: 'orders (store 201)', who: 'demo' as const, path: '/merchant/orders', ready: 'main tr[data-order]', target: 1000 },
    { name: 'orders (store 1)', who: 'big' as const, path: '/merchant/orders', ready: 'main tr[data-order]', target: 1000 },
    { name: 'customers (store 1)', who: 'big' as const, path: '/merchant/customers', ready: 'main [role=row][aria-rowindex]', target: 1000 },
  ];
  const rows: string[] = [];
  const blockRows: string[] = [];
  for (const p of list) {
    const ctx = await context(browser, p.who, 'en', 'light', 'desktop');
    const loads: { server: number; db: number; content: number; calls: string[] }[] = [];
    const blocks: Record<string, number[]> = {};
    for (let i = 0; i < 5; i++) {
      const page = await ctx.newPage();
      const calls: { path: string; total: number; db: number }[] = [];
      page.on('response', async (r) => {
        const u = new URL(r.url());
        if (!u.pathname.startsWith('/api/')) return;
        const h = r.headers()['server-timing'];
        calls.push({ path: u.pathname.replace(/^\/api/, '') + u.search, total: dur(h, 'total') ?? NaN, db: dur(h, 'db') ?? NaN });
        if (u.pathname === '/api/merchant/dashboard') {
          const j = (await r.json().catch(() => null)) as { blocks?: Record<string, { ms: number }> } | null;
          for (const [k, v] of Object.entries(j?.blocks ?? {})) (blocks[k] ??= []).push(v.ms);
        }
        if (u.pathname === '/api/merchant/dashboard/funnel') {
          const j = (await r.json().catch(() => null)) as { ms?: number } | null;
          if (j?.ms !== undefined) (blocks.funnel ??= []).push(j.ms);
        }
      });
      const t0 = Date.now();
      await page.goto(p.path);
      await expect(page.locator(p.ready).first()).toBeVisible({ timeout: 60_000 });
      const content = Date.now() - t0;
      await page.waitForLoadState('networkidle');
      const main = calls.filter((c) => !Number.isNaN(c.total) && (!p.main || c.path === p.main));
      const all = calls.filter((c) => !Number.isNaN(c.total));
      loads.push({ server: Math.max(...(p.main ? main : all).map((c) => c.total)), db: Math.max(...(p.main ? main : all).map((c) => c.db)), content, calls: all.map((c) => `\`${c.path}\` ${c.total.toFixed(1)}`) });
      await page.close();
    }
    await ctx.close();
    const server = median(loads.map((l) => l.server));
    rows.push(`| ${p.name} | \`${p.path}\` | ${server.toFixed(1)} | ${median(loads.map((l) => l.db)).toFixed(1)} | ${median(loads.map((l) => l.content)).toFixed(0)} | ${p.target} | ${server < p.target ? 'met' : 'MISSED'} |`);
    rows.push(`|  | calls (last load, server ms): ${loads.at(-1)!.calls.join(' · ')} | | | | | |`);
    if (Object.keys(blocks).length)
      blockRows.push(`| ${p.name} | ${['kpis', 'activeCustomers', 'dailySales', 'topProducts', 'paymentMix', 'lowStock', 'funnel'].map((k) => (blocks[k] ? median(blocks[k]).toFixed(1) : '–')).join(' | ')} |`);
    expect(server, `${p.name}: server time under target`).toBeLessThan(p.target);
  }
  const md = [
    '# F3 merchant page timings (read-only, real API through the vite preview proxy)',
    '',
    `Measured ${new Date().toISOString()} · 5 full loads per page, medians · production build (\`vite preview\`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).`,
    'Store 201 = the demo store (one real order); store 1 = the store with the most buyers (30,073 active customers in its window).',
    '',
    '- **server ms** = `Server-Timing: total` of the page\'s main call (dashboard: `/merchant/dashboard`; the funnel is a second request with its own skeleton, listed below); other pages: the slowest call.',
    '- **content ms** = navigation start → the page\'s data on screen (dashboard: after the funnel too).',
    '',
    '| page | path | server ms | db ms | content ms | target ms | |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
    '## Dashboard blocks (the ms badge of each card), medians',
    '',
    '| store | kpis | active customers | daily sales | top products | payment mix | low stock | funnel (own request) |',
    '|---|---|---|---|---|---|---|---|',
    ...blockRows,
    '',
  ].join('\n');
  writeFileSync(join(ROOT, 'timings-f3.md'), md);
});
