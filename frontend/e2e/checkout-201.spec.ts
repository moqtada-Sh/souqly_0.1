// WRITE suite, store 201 only (approved run): the real checkout through the UI, as the demo shopper of the demo
// store. Run only on purpose:  npm run build:demo && npx playwright test --project=checkout-201
//
// (build:demo = vite build --mode demo, which shows the decline switch; a normal build hides it)
//
// Order of the run, with the database state read between steps (backend/scripts/demo-state.ts, SELECTs bounded
// by store_id = 201):
//   S0 before → sign in, open 4 products (product_view), add Desk Lamp ×1, Notebook ×2, Last Units ×1
//   → real cart / drawer / checkout steps screenshots in 4 variants (no write) → S1
//   → 409: the review page is open, "another tab" raises Last Units to 6 (stock 5), Place → 409, cart with the
//     line highlighted → S2 (= S0: no order, no payment, stock unchanged)
//   → remove Last Units → 402: decline switched on, Place → back to payment, cart unchanged → S3 (= S0)
//   → success: Place (card) → success page → reload (GET fallback) → S4: exactly one order, one captured
//     payment, stock −1 / −2, numbering gap-free
//   → replay: the same Idempotency-Key and body again → 200, Idempotent-Replayed: true, same order → S5 (= S4)
// The successful order is KEPT (no cleanup): F3 fulfils it as the merchant.
// Only these writes may leave the browser: sign-in, cart, checkout, product_view. Anything else is aborted.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = resolve(HERE, '../../backend');
const OUT = resolve(HERE, '../../evidence/frontend/checkout-201');
const SHOTS = resolve(HERE, '../../evidence/frontend/screenshots/f2');
const DEMO = 'souqly-demo-store';
const SKU = { lamp: 'DEMO-0007', notebook: 'DEMO-0009', mug: 'DEMO-0008', lastUnits: 'DEMO-0010' } as const;
const VARIANTS = [
  { lang: 'en', theme: 'light', vp: 'desktop', size: { width: 1440, height: 900 } },
  { lang: 'en', theme: 'light', vp: 'mobile', size: { width: 390, height: 844 } },
  { lang: 'ar', theme: 'dark', vp: 'desktop', size: { width: 1440, height: 900 } },
  { lang: 'ar', theme: 'dark', vp: 'mobile', size: { width: 390, height: 844 } },
] as const;
const ALLOWED_WRITES = [/\/api\/auth\/login$/, /\/api\/cart\/items(\/\d+)?$/, /\/api\/checkout$/, /\/api\/events\/product-view$/];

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

interface DbState {
  orders: number;
  orderNumbers: string[];
  nextSeq: number;
  gapFree: boolean;
  payments: Record<string, number>;
  stock: Record<string, number>;
  maxEventId: number;
  eventsSince?: Record<string, number>;
}
const states: { label: string; s: DbState }[] = [];
function dbState(label: string, since?: number): DbState {
  const args = ['tsx', 'scripts/demo-state.ts', ...(since === undefined ? [] : [String(since)])];
  const out = execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, { cwd: BACKEND, encoding: 'utf8', shell: process.platform === 'win32' });
  const s = JSON.parse(out) as DbState;
  states.push({ label, s });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `state_${states.length - 1}_${label}.json`), `${JSON.stringify(s, null, 2)}\n`);
  return s;
}
const same = (a: DbState, b: DbState) => {
  expect(b.orders, 'orders').toBe(a.orders);
  expect(b.orderNumbers, 'order numbers').toEqual(a.orderNumbers);
  expect(b.nextSeq, 'next_seq').toBe(a.nextSeq);
  expect(b.payments, 'payments').toEqual(a.payments);
  expect(b.stock, 'stock').toEqual(a.stock);
};

async function shot(page: Page, name: string, file: string, fullPage = true) {
  mkdirSync(join(SHOTS, name), { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(SHOTS, name, `${file}.png`), fullPage });
}
async function prefs(page: Page, lang: string, theme: string, hud: boolean) {
  await page.evaluate(
    ([l, t, h]) => {
      localStorage.setItem('souqly.lang', l!);
      localStorage.setItem('souqly.theme', t!);
      localStorage.setItem('souqly.hud', h!);
    },
    [lang, theme, hud ? '1' : '0'],
  );
}
const timing = (h: string | undefined) => ({
  total: Number(/total;dur=([\d.]+)/.exec(h ?? '')?.[1] ?? NaN),
  db: Number(/db;dur=([\d.]+)/.exec(h ?? '')?.[1] ?? NaN),
});

test.describe.configure({ mode: 'serial' });
test.skip(!ENV.DEMO_SHOPPER_EMAIL || !ENV.DEMO_SHOPPER_PASSWORD, 'DEMO_SHOPPER_* not set in frontend/.env.local');

test('real checkout on store 201: 409 and decline leave no trace, one order is kept', async ({ browser }) => {
  test.setTimeout(600_000);
  const log: string[] = [];
  const S0 = dbState('before');
  expect(S0.gapFree, 'numbering gap-free before').toBe(true);

  const ctx = await browser.newContext({ viewport: VARIANTS[0].size, locale: 'en-US', reducedMotion: 'reduce' });
  await ctx.route('**/api/**', (r) => {
    const req = r.request();
    if (req.method() === 'GET') return r.continue();
    const path = new URL(req.url()).pathname;
    return ALLOWED_WRITES.some((re) => re.test(path)) ? r.continue() : r.abort();
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await prefs(page, 'en', 'light', true);

  // sign in through the UI
  await page.goto(`/login?store=${DEMO}`);
  await page.locator('main input[type=email]').fill(ENV.DEMO_SHOPPER_EMAIL!);
  await page.locator('main input[type=password]').fill(ENV.DEMO_SHOPPER_PASSWORD!);
  await page.locator('main form button[type=submit]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  const token = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('souqly.session') ?? '{}') as { token?: string }).token);
  expect(token).toBeTruthy();
  const auth = { Authorization: `Bearer ${token}` };

  // start from an empty cart (a previous, interrupted run may have left lines in Redis)
  const left = (await (await page.request.get('/api/cart', { headers: auth })).json()) as { cart: { lines: { productId: number }[] } };
  for (const l of left.cart.lines) expect((await page.request.delete(`/api/cart/items/${l.productId}`, { headers: auth })).status()).toBe(200);

  const list = (await (await page.request.get(`/api/stores/${DEMO}/products?limit=24`)).json()) as { products: { id: number; sku: string }[] };
  const id = (sku: string) => list.products.find((p) => p.sku === sku)!.id;
  const P = { lamp: id(SKU.lamp), notebook: id(SKU.notebook), mug: id(SKU.mug), lastUnits: id(SKU.lastUnits) };

  // product pages (each sends one product_view) and add to cart through the UI
  const add = async (pid: number, qty: number) => {
    await page.goto(`/s/${DEMO}/p/${pid}`);
    await expect(page.locator('#rail-title')).toBeVisible({ timeout: 30_000 });
    for (let i = 1; i < qty; i++) await page.getByRole('button', { name: 'One more' }).click();
    const done = page.waitForResponse((r) => r.url().endsWith('/api/cart/items') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Add to cart' }).click();
    expect((await done).status()).toBe(201);
  };
  await page.goto(`/s/${DEMO}/p/${P.mug}`);
  await expect(page.locator('#rail-title')).toBeVisible({ timeout: 30_000 });
  await add(P.lastUnits, 1);
  await add(P.notebook, 2);
  await add(P.lamp, 1);

  // real cart, drawer and checkout steps, 4 variants (no write: navigation and form steps only)
  for (const v of VARIANTS) {
    const file = `${v.lang}-${v.theme}-${v.vp}`;
    await page.setViewportSize(v.size);
    await prefs(page, v.lang, v.theme, false);
    await page.goto('/cart');
    await expect(page.locator('main li[data-product]')).toHaveCount(3, { timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await shot(page, 'cart', file);
    await page.goto(`/s/${DEMO}`);
    await expect(page.locator('main article').first()).toBeVisible({ timeout: 30_000 });
    await page.locator('header').getByRole('button', { name: v.lang === 'ar' ? /^السلة/ : /^Cart/ }).first().click();
    await expect(page.locator('[role=dialog] li[data-product]').first()).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, 'cart-drawer', file, false);
    await page.goto('/checkout');
    await expect(page.locator('main form input').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await page.locator('main form input').first().fill(v.lang === 'ar' ? 'الخليل' : 'Hebron');
    await shot(page, 'checkout-shipping', file);
    await page.locator('main form button[type=submit]').click();
    await expect(page.locator('main input[type=radio]').first()).toBeVisible();
    await shot(page, 'checkout-payment', file);
    await page.locator('main form button[type=submit]').click();
    await expect(page.locator('main dl').first()).toBeVisible();
    await shot(page, 'checkout-review', file);
  }
  await page.setViewportSize(VARIANTS[0].size);
  await prefs(page, 'en', 'light', true);
  const S1 = dbState('after_cart', S0.maxEventId);
  same(S0, S1);

  const toReview = async () => {
    await page.goto('/checkout');
    await expect(page.locator('main form input').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await page.locator('main form input').first().fill('Hebron');
    await page.locator('main form button[type=submit]').click();
    await expect(page.locator('main input[type=radio][value=card]')).toBeChecked(); // card is the default
    await page.locator('main form button[type=submit]').click();
    await expect(page.locator('main dl').first()).toBeVisible();
    await page.getByRole('button', { name: 'Demo mode' }).click();
    return (await page.locator('main code').first().textContent())!.trim();
  };
  const place = async () => {
    const req = page.waitForRequest((r) => r.url().endsWith('/api/checkout') && r.method() === 'POST');
    const res = page.waitForResponse((r) => r.url().endsWith('/api/checkout') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Place order' }).click();
    return { req: await req, res: await res };
  };

  // ---- 409: another tab raised Last Units above its stock after the review page was opened ----
  await toReview();
  const bump = await page.request.patch(`/api/cart/items/${P.lastUnits}`, { headers: auth, data: { qty: 6 } });
  expect(bump.status()).toBe(200);
  const r409 = await place();
  expect(r409.res.status()).toBe(409);
  const body409 = (await r409.res.json()) as { error?: { code?: string } };
  log.push(`409: ${JSON.stringify(body409)} · ${r409.res.headers()['server-timing'] ?? ''}`);
  await page.waitForURL('**/cart');
  await expect(page.locator(`main li[data-product="${P.lastUnits}"]`)).toHaveClass(/ring-1/);
  await shot(page, 'checkout-409', 'en-light-desktop');
  const S2 = dbState('after_409', S0.maxEventId);
  same(S0, S2);

  // remove Last Units through the cart page
  const del = page.waitForResponse((r) => r.url().endsWith(`/api/cart/items/${P.lastUnits}`) && r.request().method() === 'DELETE');
  await page.locator(`main li[data-product="${P.lastUnits}"]`).getByRole('button', { name: 'Remove' }).click();
  expect((await del).status()).toBe(200);
  const cartBefore = await (await page.request.get('/api/cart', { headers: auth })).json();

  // ---- 402: simulated decline ----
  await toReview();
  await page.getByRole('switch', { name: 'Simulate a declined payment' }).click();
  const r402 = await place();
  expect(r402.res.status()).toBe(402);
  log.push(`402: ${JSON.stringify(await r402.res.json())} · ${r402.res.headers()['server-timing'] ?? ''}`);
  await expect(page.locator('main [role=alert]')).toBeVisible();
  await expect(page.locator('main input[type=radio]').first()).toBeVisible();
  await shot(page, 'checkout-declined', 'en-light-desktop');
  expect(await (await page.request.get('/api/cart', { headers: auth })).json(), 'cart unchanged after decline').toEqual(cartBefore);
  const S3 = dbState('after_decline', S0.maxEventId);
  same(S0, S3);

  // ---- success: card, the switch is off on a fresh page ----
  const key = await toReview();
  await expect(page.getByRole('switch', { name: 'Simulate a declined payment' })).not.toBeChecked();
  await shot(page, 'checkout-demo', 'en-light-desktop');
  const ok = await place();
  expect(ok.res.status()).toBe(201);
  const t201 = timing(ok.res.headers()['server-timing']);
  const order = (await ok.res.json()) as { order: { order_number: string; total: string } };
  log.push(`201: ${order.order.order_number} total ${order.order.total} · ${ok.res.headers()['server-timing'] ?? ''}`);
  expect(ok.req.headers()['idempotency-key']).toBe(key);
  await page.waitForURL(`**/orders/success/${order.order.order_number}`);
  await expect(page.locator(`main a[href="/account/orders/${order.order.order_number}"]`)).toBeVisible();
  await shot(page, 'success-from-checkout', 'en-light-desktop');
  const S4 = dbState('after_success', S0.maxEventId);
  expect(S4.orders).toBe(S0.orders + 1);
  expect(S4.orderNumbers).toEqual([...S0.orderNumbers, order.order.order_number]);
  expect(S4.nextSeq).toBe(S0.nextSeq + 1);
  expect(S4.gapFree).toBe(true);
  expect(S4.payments.captured ?? 0).toBe((S0.payments.captured ?? 0) + 1);
  expect(Object.values(S4.payments).reduce((a, b) => a + b, 0)).toBe(Object.values(S0.payments).reduce((a, b) => a + b, 0) + 1);
  for (const [sku, qty] of Object.entries(S0.stock)) {
    const minus = sku === SKU.lamp ? 1 : sku === SKU.notebook ? 2 : 0;
    expect(S4.stock[sku], `stock ${sku}`).toBe(qty - minus);
  }

  // ---- replay: the same key and the same body ----
  const replay = await page.request.post('/api/checkout', {
    headers: { ...auth, 'Idempotency-Key': key, 'content-type': 'application/json' },
    data: ok.req.postData() ?? '',
  });
  expect(replay.status()).toBe(200);
  expect(replay.headers()['idempotent-replayed']).toBe('true');
  expect(((await replay.json()) as typeof order).order.order_number).toBe(order.order.order_number);
  log.push(`replay: 200 Idempotent-Replayed=true same ${order.order.order_number} · ${replay.headers()['server-timing'] ?? ''}`);
  const S5 = dbState('after_replay', S0.maxEventId);
  same(S4, S5);

  // success page after a reload: the GET /me/orders/:n fallback
  await page.reload();
  await expect(page.locator(`main a[href="/account/orders/${order.order.order_number}"]`)).toBeVisible({ timeout: 30_000 });
  await shot(page, 'success-after-reload', 'en-light-desktop');
  await ctx.close();

  // ---- evidence ----
  const d = (k: keyof DbState, a: DbState, b: DbState) => JSON.stringify(b[k]) === JSON.stringify(a[k]);
  const row = (label: string, s: DbState) =>
    `| ${label} | ${s.orders} | ${s.nextSeq} | ${s.gapFree ? 'yes' : 'NO'} | ${JSON.stringify(s.payments)} | ${s.stock[SKU.lamp]} / ${s.stock[SKU.notebook]} / ${s.stock[SKU.lastUnits]} | ${JSON.stringify(s.eventsSince ?? {})} |`;
  const md = [
    '# Real checkout on the demo store (201), through the UI',
    '',
    `Run ${new Date().toISOString()} · demo shopper of store 201 · production build in demo mode (\`npm run build:demo\`, vite preview) · backend on the dev machine, MySQL through the SSH tunnel.`,
    'States read with `backend/scripts/demo-state.ts` (SELECTs bounded by `store_id = 201`); the raw JSON of each state is next to this file.',
    '',
    '| state | orders | next_seq | gap-free | payments | stock lamp / notebook / last units | store events since S0 |',
    '|---|---|---|---|---|---|---|',
    ...states.map((x, i) => row(`S${i} ${x.label}`, x.s)),
    '',
    '## Checks',
    '',
    `- 409 (Last Units raised to 6 with 5 in stock, after the review page was open): S2 = S0 for orders, numbers, next_seq, payments, stock → ${d('stock', S0, S2) && d('orders', S0, S2) ? 'no trace' : 'TRACE'}.`,
    `- 402 (simulated decline): S3 = S0 → ${d('stock', S0, S3) && d('orders', S0, S3) && d('payments', S0, S3) ? 'no trace' : 'TRACE'}; the cart was unchanged.`,
    `- Success: exactly one order \`${order.order.order_number}\` (total ${order.order.total}), one captured payment, stock ${SKU.lamp} −1 and ${SKU.notebook} −2, every other product unchanged, next_seq +1, numbering gap-free.`,
    `- Replay with the same Idempotency-Key and body: 200, \`Idempotent-Replayed: true\`, same order number; S5 = S4.`,
    '- Events in the store since S0 are listed per state: product_view from the product pages, add_to_cart / remove_from_cart from the cart (the raise to 6 before the 409 is an add_to_cart, removing Last Units a remove_from_cart), order_placed from the one order. The 409 and the decline themselves add no event.',
    '- The order is kept on purpose (no cleanup): F3 fulfils it as the merchant.',
    '',
    '## Responses',
    '',
    ...log.map((l) => `- ${l}`),
    '',
    `Checkout POST of this run: server ${t201.total} ms (db ${t201.db} ms). p50/p95 over many runs: see measure:checkout below.`,
    '',
  ].join('\n');
  writeFileSync(join(OUT, 'report.md'), md);
});
