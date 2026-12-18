// F4 read-only suite (admin area). Every request from the browser that is not a GET is aborted. The POSTs are the
// sign-ins, made from Node (login writes nothing): the platform admin (admin@souqly.test), and merchant201 +
// merchant1 for the violation check below, all with the demo password from frontend/.env.local.
//  - screenshots of the four admin pages in en-light / ar-dark × desktop / mobile, and the report in one more currency;
//  - health page: polling (≥ 3 samples), and the tenant-violation counter rising live: merchant201 asks for an
//    order of store 1 three times (GET, answered 404; the API counts the attempt in memory and logs it, no DB write);
//  - HUD check (F4 acceptance): db/app/total of 3 requests in the HUD against the backend's own log line for the
//    same request id (BACKEND_LOG = path of the running backend's log; the check is skipped without it);
//  - timings: median of 5 loads per page.
//  → evidence/frontend/screenshots/f4/…, evidence/frontend/timings-f4.md, evidence/frontend/hud-check-f4.md
import { expect, request, test, type Browser, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../evidence/frontend');
const SHOTS = join(ROOT, 'screenshots/f4');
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
let admin: Session;

test.beforeAll(async () => {
  test.skip(!ENV.DEMO_ADMIN_EMAIL || !ENV.DEMO_ADMIN_PASSWORD, 'DEMO_ADMIN_* not set in frontend/.env.local');
  const api = await request.newContext({ baseURL: API });
  const r = await api.post('/api/auth/admin/login', { data: { email: ENV.DEMO_ADMIN_EMAIL, password: ENV.DEMO_ADMIN_PASSWORD } });
  expect(r.status(), 'admin sign-in').toBe(200);
  const j = (await r.json()) as Session;
  admin = { token: j.token, expiresAt: j.expiresAt, user: j.user };
  await api.dispose();
});

async function context(browser: Browser, lang: string, theme: 'light' | 'dark', vp: keyof typeof VIEWPORTS, hud = false) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: theme, locale: lang === 'ar' ? 'ar' : 'en-US', reducedMotion: 'reduce' });
  await ctx.addInitScript(
    ([l, t, h, s]) => {
      localStorage.setItem('souqly.lang', l!);
      localStorage.setItem('souqly.theme', t!);
      localStorage.setItem('souqly.hud', h!);
      sessionStorage.setItem('souqly.session', s!);
    },
    [lang, theme, hud ? '1' : '0', JSON.stringify(admin)],
  );
  await ctx.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  return ctx;
}
async function settle(page: Page, ready: string) {
  await expect(page.locator(ready).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle').catch(() => undefined); // health keeps polling
  await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(0);
}
const REPORT_READY = 'main [role=img]';
const pages = [
  { name: 'report', path: '/admin', ready: REPORT_READY },
  { name: 'tenants', path: '/admin/tenants', ready: 'main tr[data-tenant]' },
  { name: 'stores', path: '/admin/stores', ready: 'main tr[data-store]' },
  { name: 'health', path: '/admin/health', ready: '[data-block="db"]' },
];

for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']] as const)
  for (const vp of ['desktop', 'mobile'] as const) {
    const file = `${lang}-${theme}-${vp}`;
    test(`admin pages ${file}`, async ({ browser }) => {
      test.setTimeout(300_000);
      for (const p of pages) {
        const ctx = await context(browser, lang, theme, vp);
        const page = await ctx.newPage();
        await page.goto(p.path);
        await settle(page, p.ready);
        mkdirSync(join(SHOTS, p.name), { recursive: true });
        await page.screenshot({ path: join(SHOTS, p.name, `${file}.png`), fullPage: true });
        await ctx.close();
      }
    });
  }

test('report: currency selector, another currency and an earlier window', async ({ browser }) => {
  const ctx = await context(browser, 'en', 'light', 'desktop');
  const page = await ctx.newPage();
  await page.goto('/admin');
  await settle(page, REPORT_READY);
  await expect(page.getByRole('radio', { name: /ILS/ })).toHaveAttribute('aria-checked', 'true'); // most stores
  const jod = page.waitForResponse((r) => r.url().includes('/api/admin/reports/daily') && r.url().includes('currency=JOD'));
  await page.getByRole('radio', { name: /JOD/ }).click();
  const body = (await (await jod).json()) as { currency: string; days: unknown[] };
  expect(body.currency).toBe('JOD');
  expect(body.days.length).toBe(30);
  await expect(page).toHaveURL(/currency=JOD/);
  await settle(page, REPORT_READY);
  mkdirSync(join(SHOTS, 'report-jod'), { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'report-jod', 'en-light-desktop.png'), fullPage: true });
  await page.goto('/admin?currency=EUR&until=2026-06-30');
  await settle(page, REPORT_READY);
  await expect(page.getByRole('radio', { name: /EUR/ })).toHaveAttribute('aria-checked', 'true');
  mkdirSync(join(SHOTS, 'report-eur-june'), { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'report-eur-june', 'en-light-desktop.png'), fullPage: true });
  await ctx.close();
});

test('health: polling, and the tenant-violation counter rising live', async ({ browser }) => {
  test.setTimeout(120_000);
  const api = await request.newContext({ baseURL: API });
  const stores = (await (await api.get('/api/stores')).json()) as { stores: { id: number; slug: string }[] };
  const login = async (slug: string, id: number) => {
    const r = await api.post('/api/auth/login', { data: { storeSlug: slug, email: `merchant${id}@souqly.test`, password: ENV.DEMO_MERCHANT_PASSWORD } });
    expect(r.status(), `merchant${id} sign-in`).toBe(200);
    return ((await r.json()) as Session).token;
  };
  const m1 = await login(stores.stores.find((s) => s.id === 1)!.slug, 1);
  const m201 = await login('souqly-demo-store', 201);
  const foreign = ((await (await api.get('/api/merchant/orders', { headers: { Authorization: `Bearer ${m1}` } })).json()) as { orders: { id: number }[] }).orders[0]!.id;

  const ctx = await context(browser, 'en', 'light', 'desktop');
  const page = await ctx.newPage();
  await page.goto('/admin/health');
  await settle(page, '[data-block="db"]');
  await expect(page.locator('[data-samples]')).toHaveAttribute('data-samples', /^[3-9]|\d{2,}$/, { timeout: 30_000 }); // ≥ 3 polls
  const value = page.locator('[data-block="counter-tenantViolationAttempts"] [data-value]');
  const before = Number(await value.getAttribute('data-value'));
  for (let i = 0; i < 3; i++) {
    const r = await api.get(`/api/merchant/orders/${foreign}`, { headers: { Authorization: `Bearer ${m201}` } });
    expect(r.status(), 'another store\'s order is not found').toBe(404);
  }
  await expect(value).toHaveAttribute('data-value', String(before + 3), { timeout: 15_000 });
  mkdirSync(join(SHOTS, 'health-violations'), { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'health-violations', 'en-light-desktop.png'), fullPage: true });
  writeFileSync(
    join(ROOT, 'health-violations-f4.md'),
    [
      '# Health page: tenant-violation counter rising live (F4)',
      '',
      `Run ${new Date().toISOString()} · admin health page open (polling every 5 s) · merchant201 (store 201) asked three times for order #${foreign} of store 1:`,
      `\`GET /api/merchant/orders/${foreign}\` → 404 each time (the tenant predicate finds nothing; the API counts the attempt and logs it, no DB write).`,
      '',
      `Counter on the page: ${before} → ${before + 3}, within one poll. Screenshot: screenshots/f4/health-violations/en-light-desktop.png.`,
      '',
    ].join('\n'),
  );
  await ctx.close();
  await api.dispose();
});

// ---- HUD vs backend log (F4 acceptance) ----
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');
test('HUD db/app/total match the backend log for 3 requests', async ({ browser }) => {
  test.skip(!ENV.BACKEND_LOG || !existsSync(ENV.BACKEND_LOG), 'BACKEND_LOG (the running backend log file) not set');
  const ctx = await context(browser, 'en', 'light', 'desktop', true);
  const page = await ctx.newPage();
  // in-app navigation (sidebar links): a full reload would clear the HUD's in-memory list
  await page.goto('/admin');
  await settle(page, REPORT_READY);
  for (const [name, ready] of [['Tenants', 'main tr[data-tenant]'], ['Stores', 'main tr[data-store]']] as const) {
    await page.locator('aside').getByRole('link', { name }).click();
    await settle(page, ready);
  }
  const rows = await page.locator('tr[data-request-id]').evaluateAll((trs) =>
    trs.map((tr) => {
      const td = [...tr.querySelectorAll('td')].map((c) => c.textContent?.trim() ?? '');
      return { id: tr.getAttribute('data-request-id')!, path: td[1]!, db: Number(td[3]), app: Number(td[4]), total: Number(td[5]) };
    }),
  );
  mkdirSync(join(SHOTS, 'hud'), { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'hud', 'stores-en-light-desktop.png') });
  await page.waitForTimeout(500); // the log line is written on 'finish'
  await ctx.close();
  const log = readFileSync(ENV.BACKEND_LOG!, 'utf8').replace(ANSI, '').split(/\r?\n/);
  const picked = ['/admin/reports/daily', '/admin/tenants', '/admin/stores'].map((p) => rows.find((r) => r.path.startsWith(p))!);
  const lines: string[] = [];
  for (const r of picked) {
    expect(r, 'HUD row').toBeTruthy();
    const line = log.find((l) => l.includes(`"requestId":"${r.id}"`));
    expect(line, `log line for ${r.id}`).toBeTruthy();
    const j = JSON.parse(line!.slice(line!.indexOf('{'))) as { ms: number; dbMs: number; status: number; url: string };
    // db: the same per-request clock in the header and the log line. total: the header is written before the body,
    // the log line on 'finish', so the log may be a little later.
    // the HUD shows whole ms from 10 ms up: ±0.5 for rounding
    expect(Math.abs(r.db - j.dbMs), `${r.path} db`).toBeLessThanOrEqual(0.5);
    expect(j.ms - r.total, `${r.path} total`).toBeGreaterThanOrEqual(-0.5);
    expect(j.ms - r.total, `${r.path} total`).toBeLessThan(5);
    expect(Math.abs(r.db + r.app - r.total), `${r.path} db + app = total`).toBeLessThanOrEqual(1);
    lines.push(`| \`${r.path}\` | \`${r.id}\` | ${r.db} | ${r.app} | ${r.total} | ${j.dbMs} | ${j.ms} | ${(j.ms - r.total).toFixed(1)} |`);
  }
  writeFileSync(
    join(ROOT, 'hud-check-f4.md'),
    [
      '# HUD vs backend log, 3 sample requests (F4 acceptance)',
      '',
      `Run ${new Date().toISOString()} · admin pages with the HUD on · HUD values read from the panel; log values from the`,
      'backend\'s pino line for the same request id (`requestId`, `ms`, `dbMs`).',
      '',
      '| request | request id | HUD db | HUD app | HUD total | log dbMs | log ms | log − HUD total |',
      '|---|---|---|---|---|---|---|---|',
      ...lines,
      '',
      '- db is the same per-request clock in `Server-Timing` and in the log line: equal up to the HUD rounding (whole ms from 10 ms up).',
      '- app = total − db in the header. The log\'s `ms` is taken on `finish` (after the body is sent), the header\'s',
      '  total when the head is written, so the log is a fraction of a millisecond to a few ms later.',
      '- Screenshot of the HUD: screenshots/f4/hud/stores-en-light-desktop.png.',
      '',
    ].join('\n'),
  );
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
    { name: 'GMV report (ILS, 44 stores)', path: '/admin', ready: REPORT_READY, target: 2000 },
    { name: 'GMV report (EUR, 35 stores)', path: '/admin?currency=EUR', ready: REPORT_READY, target: 2000 },
    { name: 'GMV report (INR, 2 stores)', path: '/admin?currency=INR', ready: REPORT_READY, target: 2000 },
    { name: 'tenants', path: '/admin/tenants', ready: 'main tr[data-tenant]', target: 1000 },
    { name: 'stores', path: '/admin/stores', ready: 'main tr[data-store]', target: 1000 },
    { name: 'health', path: '/admin/health', ready: '[data-block="db"]', target: 1000 },
  ];
  const rows: string[] = [];
  for (const p of list) {
    const ctx = await context(browser, 'en', 'light', 'desktop');
    const loads: { server: number; db: number; content: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const page = await ctx.newPage();
      const calls: { total: number; db: number }[] = [];
      page.on('response', (r) => {
        const u = new URL(r.url());
        if (!u.pathname.startsWith('/api/admin')) return;
        const h = r.headers()['server-timing'];
        calls.push({ total: dur(h, 'total') ?? NaN, db: dur(h, 'db') ?? NaN });
      });
      const t0 = Date.now();
      await page.goto(p.path);
      await expect(page.locator(p.ready).first()).toBeVisible({ timeout: 60_000 });
      const content = Date.now() - t0;
      const ok = calls.filter((c) => !Number.isNaN(c.total));
      loads.push({ server: Math.max(...ok.map((c) => c.total)), db: Math.max(...ok.map((c) => c.db)), content });
      await page.close();
    }
    await ctx.close();
    const server = median(loads.map((l) => l.server));
    rows.push(`| ${p.name} | \`${p.path}\` | ${server.toFixed(1)} | ${median(loads.map((l) => l.db)).toFixed(1)} | ${median(loads.map((l) => l.content)).toFixed(0)} | ${p.target} | ${server < p.target ? 'met' : 'MISSED'} |`);
    expect(server, `${p.name}: server time under target`).toBeLessThan(p.target);
  }
  writeFileSync(
    join(ROOT, 'timings-f4.md'),
    [
      '# F4 admin page timings (read-only, real API through the vite preview proxy)',
      '',
      `Measured ${new Date().toISOString()} · 5 full loads per page, medians · production build (\`vite preview\`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).`,
      '',
      '- **server ms** = `Server-Timing: total` of the page\'s admin call (the first poll on the health page).',
      '- **content ms** = navigation start → the page\'s data on screen.',
      '- Targets from the spec §6: GMV report < 2 s, tenants / stores / health < 1 s.',
      '',
      '| page | path | server ms | db ms | content ms | target ms | |',
      '|---|---|---|---|---|---|---|',
      ...rows,
      '',
    ].join('\n'),
  );
});
