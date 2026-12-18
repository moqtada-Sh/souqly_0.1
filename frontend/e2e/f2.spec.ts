// F2 read-only suite (shopper flow), no mocks. Every request that is not a GET is aborted at the browser, so
// nothing here can write: no cart change, no product_view, no checkout. The one POST is the sign-in of the demo
// shopper of store 201 (shopper1@demo.souqly.test, credentials from frontend/.env.local), made from Node: login
// reads users and writes nothing to the database.
// Real data, GET through the vite preview proxy: login, register, guest cart, and the demo shopper's own pages:
// the empty cart, the success page of the kept demo order (its GET /me/orders/:n fallback), my orders, the order
// detail and the account with "recently viewed" (written by the approved checkout-201 run).
// The filled cart, drawer and checkout steps come from that write run (checkout-201.spec.ts), not from here.
//  → evidence/frontend/screenshots/f2/<page>/<lang>-<theme>-<viewport>.png and evidence/frontend/timings-f2.md
import { expect, request, test, type Browser, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../evidence/frontend');
const SHOTS = join(ROOT, 'screenshots/f2');
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } } as const;
const DEMO = 'souqly-demo-store';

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

let session: { token: string; expiresAt: string; user: unknown };
let order: string;

test.beforeAll(async () => {
  test.skip(!ENV.DEMO_SHOPPER_EMAIL || !ENV.DEMO_SHOPPER_PASSWORD, 'DEMO_SHOPPER_* not set in frontend/.env.local');
  const api = await request.newContext({ baseURL: API });
  const r = await api.post('/api/auth/login', { data: { storeSlug: DEMO, email: ENV.DEMO_SHOPPER_EMAIL, password: ENV.DEMO_SHOPPER_PASSWORD } });
  expect(r.status(), 'demo shopper sign-in').toBe(200);
  const j = (await r.json()) as typeof session;
  session = { token: j.token, expiresAt: j.expiresAt, user: j.user };
  // the newest order of the demo shopper: the kept real order of the checkout-201 run
  const mine = (await (await api.get('/api/me/orders', { headers: { Authorization: `Bearer ${j.token}` } })).json()) as { orders: { order_number: string }[] };
  test.skip(mine.orders.length === 0, 'the demo shopper has no order yet: run the approved checkout-201 suite first');
  order = mine.orders[0]!.order_number;
  await api.dispose();
});

async function context(browser: Browser, lang: string, theme: 'light' | 'dark', vp: keyof typeof VIEWPORTS, opts: { signedIn?: boolean; hud?: boolean } = {}) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: theme, locale: lang === 'ar' ? 'ar' : 'en-US' });
  await ctx.addInitScript(
    ([l, t, h, s]) => {
      localStorage.setItem('souqly.lang', l!);
      localStorage.setItem('souqly.theme', t!);
      localStorage.setItem('souqly.hud', h!);
      if (s) sessionStorage.setItem('souqly.session', s);
    },
    [lang, theme, opts.hud ? '1' : '0', opts.signedIn ? JSON.stringify(session) : ''],
  );
  // anything that is not a GET never leaves the browser
  await ctx.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  return ctx;
}

async function settle(page: Page, ready: string) {
  await expect(page.locator(ready).first()).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(150);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(0);
}
async function shot(page: Page, name: string, file: string, fullPage = true) {
  mkdirSync(join(SHOTS, name), { recursive: true });
  await page.screenshot({ path: join(SHOTS, name, `${file}.png`), fullPage });
}

interface Shot {
  name: string;
  path: string;
  ready: string;
  signedIn?: boolean;
}
const SHOTS_LIST = (): Shot[] => [
  { name: 'login', path: `/login?store=${DEMO}`, ready: 'main input[type=email]' },
  { name: 'login-merchant', path: '/login?as=merchant', ready: 'main [role=tablist]' },
  { name: 'register', path: `/register?store=${DEMO}`, ready: 'main input[type=email]' },
  { name: 'cart-guest', path: '/cart', ready: 'main a[href^="/login"]' },
  { name: 'cart-empty', path: '/cart', ready: 'main h2', signedIn: true },
  { name: 'success', path: `/orders/success/${order}`, ready: `main a[href="/account/orders/${order}"]`, signedIn: true },
  { name: 'orders', path: '/account/orders', ready: 'main li a[href^="/account/orders/"]', signedIn: true },
  { name: 'order', path: `/account/orders/${order}`, ready: 'main #items-title ~ *', signedIn: true },
  { name: 'account', path: '/account', ready: 'main li a[href*="/p/"]', signedIn: true },
];

for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']] as const)
  for (const vp of ['desktop', 'mobile'] as const) {
    const file = `${lang}-${theme}-${vp}`;
    test(`pages ${file}`, async ({ browser }) => {
      test.setTimeout(180_000);
      for (const s of SHOTS_LIST()) {
        const ctx = await context(browser, lang, theme, vp, { signedIn: s.signedIn });
        const page = await ctx.newPage();
        await page.goto(s.path);
        await settle(page, s.ready);
        await shot(page, s.name, file);
        await ctx.close();
      }
    });

  }

// ---- timings (real API only, no mocks) ----
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const dur = (h: string | undefined, name: string) => {
  const m = h ? new RegExp(`${name};dur=([\\d.]+)`).exec(h) : null;
  return m ? Number(m[1]) : undefined;
};

test('timings: median of 5 loads per page (real API)', async ({ browser }) => {
  test.setTimeout(300_000);
  const pages = [
    { name: 'login (store picker: every store page)', path: `/login?store=${DEMO}`, ready: 'main input[type=email]', signedIn: false },
    { name: 'register', path: `/register?store=${DEMO}`, ready: 'main input[type=email]', signedIn: false },
    { name: 'cart (shopper)', path: '/cart', ready: 'main h2', signedIn: true },
    { name: 'my orders', path: '/account/orders', ready: 'main li a[href^="/account/orders/"]', signedIn: true },
    { name: 'order detail', path: `/account/orders/${order}`, ready: 'main #items-title ~ *', signedIn: true },
    { name: 'success (GET fallback)', path: `/orders/success/${order}`, ready: `main a[href="/account/orders/${order}"]`, signedIn: true },
    { name: 'account + recently viewed', path: '/account', ready: 'main li a[href*="/p/"]', signedIn: true },
  ];
  const rows: string[] = [];
  for (const p of pages) {
    const ctx = await context(browser, 'en', 'light', 'desktop', { signedIn: p.signedIn });
    const loads: { server: number; db: number; content: number; calls: string[] }[] = [];
    for (let i = 0; i < 5; i++) {
      const page = await ctx.newPage();
      const calls: { path: string; total: number; db: number }[] = [];
      page.on('response', (r) => {
        const u = new URL(r.url());
        if (!u.pathname.startsWith('/api/')) return;
        const h = r.headers()['server-timing'];
        calls.push({ path: u.pathname.replace(/^\/api/, '') + u.search, total: dur(h, 'total') ?? NaN, db: dur(h, 'db') ?? NaN });
      });
      const t0 = Date.now();
      await page.goto(p.path);
      await expect(page.locator(p.ready).first()).toBeVisible({ timeout: 30_000 });
      const content = Date.now() - t0;
      await page.waitForLoadState('networkidle');
      const ok = calls.filter((x) => !Number.isNaN(x.total));
      loads.push({ server: Math.max(...ok.map((x) => x.total)), db: Math.max(...ok.map((x) => x.db)), content, calls: ok.map((x) => `\`${x.path}\` ${x.total.toFixed(1)}`) });
      await page.close();
    }
    await ctx.close();
    const server = median(loads.map((l) => l.server));
    rows.push(`| ${p.name} | \`${p.path}\` | ${server.toFixed(1)} | ${median(loads.map((l) => l.db)).toFixed(1)} | ${median(loads.map((l) => l.content)).toFixed(0)} | 1000 | ${server < 1000 ? 'met' : 'MISSED'} |`);
    rows.push(`|  | calls (last load, server ms): ${loads.at(-1)!.calls.join(' · ')} | | | | | |`);
    expect(server, `${p.name}: server time under 1 s`).toBeLessThan(1000);
  }
  const md = [
    '# F2 page timings (read-only, real API through the vite preview proxy)',
    '',
    `Measured ${new Date().toISOString()} · 5 full loads per page, medians · production build (\`vite preview\`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).`,
    'Signed-in pages use the demo shopper of store 201 with its real data (the kept order of the checkout-201 run, 4 recently viewed products, an empty cart). The checkout itself: evidence/frontend/checkout-201/report.md.',
    '',
    '- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (what the DB Insight HUD shows).',
    '- **db ms** = `Server-Timing: db` of that call. **content ms** = navigation start → real content on screen.',
    '',
    '| page | path | server ms | db ms | content ms | target ms | |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
  writeFileSync(join(ROOT, 'timings-f2.md'), md);
});
