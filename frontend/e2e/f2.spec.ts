// F2 read-only suite (shopper flow). Every request that is not a GET is aborted at the browser, so nothing here can
// write: no cart change, no product_view, no checkout. The one POST is the sign-in of the demo shopper of store 201
// (shopper1@demo.souqly.test, credentials from frontend/.env.local), made from Node: login reads users and writes
// nothing to the database.
//  - real (GET through the vite preview proxy): login, register, guest cart, and the demo shopper's own account,
//    orders and cart, which are empty on store 201 → their empty states.
//  - mocked (route.fulfill with the API's response shapes, real demo-store products): a filled cart and drawer,
//    the checkout steps up to review (the "Place order" button is never pressed), the success page through its
//    GET /me/orders/:n fallback, my orders, an order detail and "recently viewed". Filling them for real would need
//    writes or a real checkout, which waits for approval.
//  → evidence/frontend/screenshots/f2/<page>/<lang>-<theme>-<viewport>.png and evidence/frontend/timings-f2.md
import { expect, request, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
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

interface DemoProduct {
  id: number;
  sku: string;
  title: string;
  category: string;
  price: string;
  stock_qty: number;
}
let session: { token: string; expiresAt: string; user: unknown };
let products: DemoProduct[];

test.beforeAll(async () => {
  test.skip(!ENV.DEMO_SHOPPER_EMAIL || !ENV.DEMO_SHOPPER_PASSWORD, 'DEMO_SHOPPER_* not set in frontend/.env.local');
  const api = await request.newContext({ baseURL: API });
  const r = await api.post('/api/auth/login', { data: { storeSlug: DEMO, email: ENV.DEMO_SHOPPER_EMAIL, password: ENV.DEMO_SHOPPER_PASSWORD } });
  expect(r.status(), 'demo shopper sign-in').toBe(200);
  const j = (await r.json()) as typeof session;
  session = { token: j.token, expiresAt: j.expiresAt, user: j.user };
  products = ((await (await api.get(`/api/stores/${DEMO}/products?limit=24`)).json()) as { products: DemoProduct[] }).products;
  await api.dispose();
});

// ---- mocked answers, built from real demo-store products ----
const money = (c: number) => (c / 100).toFixed(2);
const c = (s: string) => Math.round(Number(s) * 100);
function cartBody(problem = false) {
  const pick = products.filter((p) => p.stock_qty > 0).slice(0, 3);
  const lines = pick.map((p, i) => {
    const qty = [2, 1, 3][i]!;
    const bad = problem && i === 2;
    return {
      productId: p.id,
      qty: bad ? 5 : qty,
      sku: p.sku,
      title: p.title,
      price: p.price,
      stockQty: bad ? 3 : p.stock_qty,
      lineTotal: money(c(p.price) * (bad ? 5 : qty)),
      problem: bad ? 'insufficient_stock' : null,
    };
  });
  const subtotal = lines.reduce((s, l) => s + c(l.lineTotal), 0);
  return { cart: { lines, itemCount: lines.reduce((s, l) => s + l.qty, 0), subtotal: money(subtotal), canCheckout: !problem } };
}
const NOW = Date.now();
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
const STATUSES = ['delivered', 'shipped', 'paid', 'pending', 'fulfilled', 'cancelled', 'delivered', 'refunded'] as const;
const ORDER = 'SO-201-2612-000184';
function ordersBody() {
  return {
    orders: STATUSES.map((status, i) => ({ id: 5_800_000 + 20 - i, order_number: i === 1 ? ORDER : `SO-201-2612-0001${70 + 8 - i}`, status, total: money(1850 + i * 1337), created_at: ago(6 + i * 53) })),
    nextCursor: null,
  };
}
function orderBody() {
  const { cart } = cartBody();
  const sub = c(cart.subtotal);
  const ship = sub >= 5000 ? 0 : 500;
  return {
    order: { id: 5_800_019, order_number: ORDER, store_id: 201, status: 'shipped', subtotal: cart.subtotal, shipping_fee: money(ship), discount: '0.00', total: money(sub + ship), created_at: ago(30) },
    items: cart.lines.map((l) => ({ product_id: l.productId, title: l.title, quantity: l.qty, unit_price: l.price, line_total: l.lineTotal })),
    payments: [{ provider: 'card', status: 'captured', amount: money(sub + ship), currency: 'USD', created_at: ago(30) }],
  };
}
function recentBody() {
  return { products: products.slice(0, 5).map((p, i) => ({ product_id: p.id, title: p.title, price: p.price, last_seen: ago(0.2 + i * 5) })) };
}

type Mock = 'cart' | 'cartProblem' | 'orders' | 'order' | 'recent';
async function mock(ctx: BrowserContext, which: Mock[]) {
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'server-timing': 'mock;desc="mocked in the test"' }, body: JSON.stringify(body) });
  if (which.includes('cart') || which.includes('cartProblem')) await ctx.route('**/api/cart', (r) => r.fulfill(json(cartBody(which.includes('cartProblem')))));
  if (which.includes('orders')) await ctx.route(/\/api\/me\/orders(\?.*)?$/, (r) => r.fulfill(json(ordersBody())));
  if (which.includes('order')) await ctx.route(/\/api\/me\/orders\/[^/?]+$/, (r) => r.fulfill(json(orderBody())));
  if (which.includes('recent')) await ctx.route('**/api/me/recently-viewed', (r) => r.fulfill(json(recentBody())));
}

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
  // registered first = lowest priority: mocks added later win; anything that is not a GET never leaves the browser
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
  mocks?: Mock[];
}
const SHOTS_LIST = (): Shot[] => [
  { name: 'login', path: `/login?store=${DEMO}`, ready: 'main input[type=email]' },
  { name: 'login-merchant', path: '/login?as=merchant', ready: 'main [role=tablist]' },
  { name: 'register', path: `/register?store=${DEMO}`, ready: 'main input[type=email]' },
  { name: 'cart-guest', path: '/cart', ready: 'main a[href^="/login"]' },
  { name: 'cart-empty', path: '/cart', ready: 'main h2', signedIn: true },
  { name: 'orders-empty', path: '/account/orders', ready: 'main h2', signedIn: true },
  { name: 'account-empty', path: '/account', ready: '#recent-title ~ p', signedIn: true },
  { name: 'cart', path: '/cart', ready: 'main li[data-product]', signedIn: true, mocks: ['cart'] },
  { name: 'cart-problem', path: '/cart', ready: 'main [role=status]', signedIn: true, mocks: ['cartProblem'] },
  { name: 'success', path: `/orders/success/${ORDER}`, ready: `main a[href="/account/orders/${ORDER}"]`, signedIn: true, mocks: ['order'] },
  { name: 'orders', path: '/account/orders', ready: 'main li a[href^="/account/orders/"]', signedIn: true, mocks: ['orders', 'order'] },
  { name: 'order', path: `/account/orders/${ORDER}`, ready: 'main #items-title ~ ul, main #items-title ~ *', signedIn: true, mocks: ['order'] },
  { name: 'account', path: '/account', ready: 'main li a[href*="/p/"]', signedIn: true, mocks: ['recent'] },
];

for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']] as const)
  for (const vp of ['desktop', 'mobile'] as const) {
    const file = `${lang}-${theme}-${vp}`;
    test(`pages ${file}`, async ({ browser }) => {
      test.setTimeout(180_000);
      for (const s of SHOTS_LIST()) {
        const ctx = await context(browser, lang, theme, vp, { signedIn: s.signedIn });
        if (s.mocks) await mock(ctx, s.mocks);
        const page = await ctx.newPage();
        await page.goto(s.path);
        await settle(page, s.ready);
        await shot(page, s.name, file);
        await ctx.close();
      }
    });

    test(`checkout steps + drawer ${file}`, async ({ browser }) => {
      const ctx = await context(browser, lang, theme, vp, { signedIn: true });
      await mock(ctx, ['cart']);
      const page = await ctx.newPage();
      // cart drawer, opened from the header on the store page
      await page.goto(`/s/${DEMO}`);
      await settle(page, 'main article');
      await page.locator('header').getByRole('button', { name: lang === 'ar' ? /^السلة/ : /^Cart/ }).first().click();
      await expect(page.locator('[role=dialog] li[data-product]').first()).toBeVisible();
      await page.waitForTimeout(400);
      await shot(page, 'cart-drawer', file, false);
      // checkout: shipping → payment → review (never placed)
      await page.goto('/checkout');
      await settle(page, 'main form input');
      await page.locator('main form input').first().fill(lang === 'ar' ? 'الخليل' : 'Hebron');
      await shot(page, 'checkout-shipping', file);
      await page.locator('main form button[type=submit]').click();
      await settle(page, 'main input[type=radio]');
      await shot(page, 'checkout-payment', file);
      await page.locator('main form button[type=submit]').click();
      await settle(page, 'main dl');
      await shot(page, 'checkout-review', file);
      await ctx.close();
    });
  }

test('checkout review with the HUD on: demo box shows the idempotency key', async ({ browser }) => {
  const ctx = await context(browser, 'en', 'light', 'desktop', { signedIn: true, hud: true });
  await mock(ctx, ['cart']);
  const page = await ctx.newPage();
  await page.goto('/checkout');
  await settle(page, 'main form input');
  await page.locator('main form input').first().fill('Hebron');
  await page.locator('main form button[type=submit]').click();
  await page.locator('main form button[type=submit]').click();
  await settle(page, 'main dl');
  await page.getByRole('button', { name: 'Demo mode' }).click();
  await expect(page.locator('main code').first()).toHaveText(/^[0-9a-f-]{36}$/);
  await shot(page, 'checkout-demo', 'en-light-desktop');
  await ctx.close();
});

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
    { name: 'my orders', path: '/account/orders', ready: 'main h2', signedIn: true },
    { name: 'account + recently viewed', path: '/account', ready: '#recent-title ~ p', signedIn: true },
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
    'Signed-in pages use the demo shopper of store 201 (empty cart, no orders yet), so they show their empty states; the filled screenshots are mocked and not timed.',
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
