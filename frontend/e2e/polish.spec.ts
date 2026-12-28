// Polish before/after screenshots (read-only): every non-GET from the browser is aborted; the three sign-ins are made
// from Node (a login writes nothing). One shot per page in en-light desktop and ar-dark mobile (plus ar-light
// desktop for the shop pages), into evidence/frontend/polish/<POLISH_PHASE>/ (before | after).
//   POLISH_PHASE=before npx playwright test --project=polish
import { expect, request, test, type Browser, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PHASE = process.env.POLISH_PHASE ?? 'after';
const OUT = resolve(HERE, `../../evidence/frontend/polish/${PHASE}`);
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

type Who = 'guest' | 'shopper' | 'merchant' | 'admin';
const sessions: Partial<Record<Who, string>> = {};
let productId = 0;
let realSlug = '';

test.beforeAll(async () => {
  const api = await request.newContext({ baseURL: API });
  const login = async (path: string, data: object) => {
    const r = await api.post(path, { data });
    expect(r.status(), path).toBe(200);
    const j = (await r.json()) as { token: string; expiresAt: string; user: unknown };
    return JSON.stringify({ token: j.token, expiresAt: j.expiresAt, user: j.user });
  };
  sessions.shopper = await login('/api/auth/login', { storeSlug: DEMO, email: ENV.DEMO_SHOPPER_EMAIL, password: ENV.DEMO_SHOPPER_PASSWORD });
  sessions.merchant = await login('/api/auth/login', { storeSlug: DEMO, email: ENV.DEMO_MERCHANT_EMAIL, password: ENV.DEMO_MERCHANT_PASSWORD });
  sessions.admin = await login('/api/auth/admin/login', { email: ENV.DEMO_ADMIN_EMAIL, password: ENV.DEMO_ADMIN_PASSWORD });
  const p = (await (await api.get(`/api/stores/${DEMO}/products?page=1`)).json()) as { products: { id: number }[] };
  productId = p.products[0]?.id ?? 0;
  const s = (await (await api.get('/api/stores')).json()) as { stores: { slug: string }[] };
  realSlug = s.stores.find((x) => x.slug !== DEMO)?.slug ?? DEMO;
  await api.dispose();
});

async function open(browser: Browser, who: Who, lang: 'en' | 'ar', theme: 'light' | 'dark', vp: keyof typeof VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: theme, locale: lang === 'ar' ? 'ar' : 'en-US', reducedMotion: 'reduce' });
  await ctx.addInitScript(
    ([l, t, s]) => {
      localStorage.setItem('souqly.lang', l!);
      localStorage.setItem('souqly.theme', t!);
      localStorage.setItem('souqly.hud', '0');
      if (s) sessionStorage.setItem('souqly.session', s);
    },
    [lang, theme, who === 'guest' ? '' : (sessions[who] ?? '')],
  );
  await ctx.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  return ctx;
}

async function settle(page: Page) {
  await expect(page.locator('main').first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
  // Lazy photos below the fold load only when scrolled near: walk the page once, wait for every image, go back up.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    await Promise.race([new Promise((r) => setTimeout(r, 8000)), Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; })))]);
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(600);
}

const PAGES: { name: string; who: Who; path: () => string; shop?: boolean }[] = [
  { name: 'home', who: 'guest', path: () => '/', shop: true },
  { name: 'store-demo', who: 'guest', path: () => `/s/${DEMO}`, shop: true },
  { name: 'store-real', who: 'guest', path: () => `/s/${realSlug}`, shop: true },
  { name: 'product', who: 'guest', path: () => `/s/${DEMO}/p/${productId}`, shop: true },
  { name: 'search', who: 'guest', path: () => '/search?q=lamp', shop: true },
  { name: 'search-empty', who: 'guest', path: () => '/search?q=zzqxv', shop: true },
  { name: 'login', who: 'guest', path: () => '/login', shop: true },
  { name: 'not-found', who: 'guest', path: () => '/nothing-here', shop: true },
  { name: 'cart', who: 'shopper', path: () => '/cart', shop: true },
  { name: 'checkout', who: 'shopper', path: () => '/checkout', shop: true },
  { name: 'my-orders', who: 'shopper', path: () => '/account/orders', shop: true },
  { name: 'merchant-dashboard', who: 'merchant', path: () => '/merchant' },
  { name: 'merchant-orders', who: 'merchant', path: () => '/merchant/orders' },
  { name: 'merchant-products', who: 'merchant', path: () => '/merchant/products' },
  { name: 'admin-report', who: 'admin', path: () => '/admin' },
  { name: 'admin-stores', who: 'admin', path: () => '/admin/stores' },
  { name: 'admin-health', who: 'admin', path: () => '/admin/health' },
  { name: 'admin-shards', who: 'admin', path: () => '/admin/shards' },
];
const COMBOS = [
  { lang: 'en', theme: 'light', vp: 'desktop', all: true },
  { lang: 'ar', theme: 'dark', vp: 'mobile', all: true },
  { lang: 'ar', theme: 'light', vp: 'desktop', all: false },
] as const;

for (const c of COMBOS) {
  test(`polish ${c.lang}-${c.theme}-${c.vp}`, async ({ browser }) => {
    test.setTimeout(10 * 60_000);
    const dir = join(OUT, `${c.lang}-${c.theme}-${c.vp}`);
    mkdirSync(dir, { recursive: true });
    for (const p of PAGES) {
      if (!c.all && !p.shop) continue;
      const ctx = await open(browser, p.who, c.lang, c.theme, c.vp);
      const page = await ctx.newPage();
      await page.goto(p.path());
      await settle(page);
      await page.screenshot({ path: join(dir, `${p.name}.png`), fullPage: c.vp === 'desktop' ? false : true });
      await ctx.close();
    }
  });
}
