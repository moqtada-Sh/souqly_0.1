// F1 read-only suite against the REAL API (vite preview proxies /api to the backend on :4000). Every request that
// is not a GET is aborted, so it can never write. Needs the backend running.
//  - screenshots: home, store, product, search × (en-light, ar-dark) × (desktop, mobile)
//      → evidence/frontend/screenshots/f1/<page>/<lang>-<theme>-<viewport>.png (+ the HUD open on the store page)
//  - timings: each page loaded 5 times; the server's own Server-Timing (what the HUD shows) and the time until the
//    real content is on screen; medians → evidence/frontend/timings-f1.md (summary of all pages: node e2e/timings-summary.mjs → timings.md)
import { expect, request, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../evidence/frontend');
const SHOTS = join(ROOT, 'screenshots/f1');
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } } as const;
const API = process.env.SOUQLY_API ?? 'http://localhost:4000';
const TERM = 'lamp';

interface Target {
  store: string;
  product: number;
}
let target: Target;

test.beforeAll(async () => {
  // a real, busy store and one of its in-stock products, read from the API itself
  const api = await request.newContext({ baseURL: API });
  const stores = (await (await api.get('/api/stores')).json()) as { stores: { slug: string; products: number }[] };
  const store = [...stores.stores].sort((a, b) => b.products - a.products)[0]!.slug;
  const list = (await (await api.get(`/api/stores/${store}/products`)).json()) as { products: { id: number; stock_qty: number }[] };
  target = { store, product: list.products.find((p) => p.stock_qty >= 10)!.id };
  await api.dispose();
});

const pages = () => [
  { name: 'home', path: '/', ready: '#stores a', target: 1000 },
  { name: 'store', path: `/s/${target.store}`, ready: 'main article', target: 1000 },
  { name: 'product', path: `/s/${target.store}/p/${target.product}`, ready: '#rail-title', target: 1000 },
  { name: 'search', path: `/search?q=${TERM}`, ready: 'main section :is(article, li)', target: 2000 }, // phones get the compact list (li)
];

async function context(browser: Browser, lang: string, theme: 'light' | 'dark', vp: keyof typeof VIEWPORTS, hud = false) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: theme, locale: lang === 'ar' ? 'ar' : 'en-US' });
  await ctx.addInitScript(([l, t, h]) => {
    localStorage.setItem('souqly.lang', l!);
    localStorage.setItem('souqly.theme', t!);
    localStorage.setItem('souqly.hud', h!);
  }, [lang, theme, hud ? '1' : '0']);
  await ctx.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  return ctx;
}

async function settle(page: Page, ready: string) {
  await expect(page.locator(ready).first()).toBeVisible({ timeout: 30_000 });
  await page.addStyleTag({ content: '.arcade-track{animation-play-state:paused!important}' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(0);
}

for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']] as const)
  for (const vp of ['desktop', 'mobile'] as const)
    test(`screens ${lang}-${theme}-${vp}`, async ({ browser }) => {
      const ctx = await context(browser, lang, theme, vp);
      for (const p of pages()) {
        const page = await ctx.newPage();
        await page.goto(p.path);
        await settle(page, p.ready);
        mkdirSync(join(SHOTS, p.name), { recursive: true });
        await page.screenshot({ path: join(SHOTS, p.name, `${lang}-${theme}-${vp}.png`), fullPage: true });
        await page.close();
      }
      await ctx.close();
    });

test('HUD open on the store page', async ({ browser }) => {
  const ctx = await context(browser, 'en', 'light', 'desktop', true);
  const page = await ctx.newPage();
  await page.goto(pages()[1]!.path);
  await settle(page, 'main article');
  await expect(page.getByRole('region', { name: 'DB Insight' }).locator('tbody tr').first()).toBeVisible();
  mkdirSync(join(SHOTS, 'hud'), { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'hud', 'store-en-light-desktop.png') });
  await ctx.close();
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

test('timings: median of 5 loads per page', async ({ browser }) => {
  test.setTimeout(240_000);
  const rows: string[] = [];
  const ctx = await context(browser, 'en', 'light', 'desktop');
  for (const p of pages()) {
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
      // requests of one page run in parallel: the page waits for the slowest one
      loads.push({
        server: Math.max(...calls.map((c) => c.total)),
        db: Math.max(...calls.map((c) => c.db)),
        content,
        calls: calls.map((c) => `\`${c.path}\` ${c.total.toFixed(1)}`),
      });
      await page.close();
    }
    const server = median(loads.map((l) => l.server));
    const db = median(loads.map((l) => l.db));
    const content = median(loads.map((l) => l.content));
    rows.push(
      `| ${p.name} | \`${p.path}\` | ${server.toFixed(1)} | ${db.toFixed(1)} | ${content.toFixed(0)} | ${p.target} | ${server < p.target ? 'met' : 'MISSED'} |`,
    );
    rows.push(`|  | calls (last load, server ms): ${loads.at(-1)!.calls.join(' · ')} | | | | | |`);
    expect(server, `${p.name}: server time under target`).toBeLessThan(p.target);
  }
  await ctx.close();
  const md = [
    '# F1 page timings (read-only, real API through the vite preview proxy)',
    '',
    `Measured ${new Date().toISOString()} · 5 full loads per page, medians · production build (\`vite preview\`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).`,
    '',
    '- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (the number the DB Insight HUD shows). The page calls run in parallel, so this is what the page waits for.',
    '- **db ms** = `Server-Timing: db` of that slowest call.',
    '- **content ms** = from navigation start to the real content on screen (client side, includes the tunnel, JS and render).',
    '- **target** = grading sheet (store pages 1 s, search 2 s), compared with the server time like the HUD dot.',
    '',
    '| page | path | server ms | db ms | content ms | target ms | |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
  writeFileSync(join(ROOT, 'timings-f1.md'), md);
});
