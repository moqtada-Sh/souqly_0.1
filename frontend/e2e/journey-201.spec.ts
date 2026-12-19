// WRITE suite, store 201 only (F5, approved 19 Dec). The whole loop, through the UI, then put back:
//   1. a shopper buys with the KEYBOARD ONLY, in English (LTR): sign in, store, product, add to cart, drawer,
//      checkout (shipping → payment → review), place order → success page;
//   2. merchant201 finds that order and marks it fulfilled;
//   3. the shopper, keyboard only, in Arabic (RTL), adds a product and pays with the simulated decline → 402:
//      the cart and the database are exactly as before the attempt;
//   4. restore: backend/scripts/demo-snapshot.ts restore (restoreDemo + assertGapFree). S201-00000001, the order
//      kept from the first real checkout, existed before the snapshot and stays as it is.
// Needs the demo build (npm run build:demo: the decline switch) and DEMO_SHOPPER_* / DEMO_MERCHANT_* in .env.local.
// Writes allowed out of the browser: sign-in, cart items, checkout, product-view, merchant order status.
//   npx playwright test --project=journey-201
import { expect, test, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = resolve(HERE, '../../backend');
const OUT = resolve(HERE, '../../evidence/frontend/journey-201');
const SHOTS = resolve(HERE, '../../evidence/frontend/screenshots/f5/journey');
const DEMO = 'souqly-demo-store';
const ALLOWED_WRITES = [
  /\/api\/auth\/login$/,
  /\/api\/cart\/items(\/\d+)?$/,
  /\/api\/checkout$/,
  /\/api\/events\/product-view$/,
  /\/api\/merchant\/orders\/\d+\/status$/,
];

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
  orderStatus: Record<string, string>;
  nextSeq: number;
  gapFree: boolean;
  payments: Record<string, number>;
  stock: Record<string, number>;
  products: number;
  catalog: Record<string, { price: string; active: boolean }>;
  maxEventId: number;
}
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const run = (args: string[]) => execFileSync(npx, ['tsx', ...args], { cwd: BACKEND, encoding: 'utf8', shell: process.platform === 'win32' });
const dbState = () => JSON.parse(run(['scripts/demo-state.ts'])) as DbState;
const comparable = ({ maxEventId: _m, ...s }: DbState) => s;

/** Press Tab (or Shift+Tab) until `target` has the focus: proof that a keyboard user can reach it. */
async function tabTo(page: Page, target: Locator, back = false, max = 250) {
  await expect(target).toBeVisible({ timeout: 30_000 });
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement || el.contains(document.activeElement))) return i;
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`not reachable with ${back ? 'Shift+Tab' : 'Tab'}: ${target}`);
}
/** The focused element shows a visible focus ring (outline from :focus-visible, or a ring box-shadow). */
async function focusRing(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    const s = getComputedStyle(el);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });
}
/** Empty the signed-in shopper's cart (writes allowed: cart items). */
async function clearCart(page: Page) {
  await page.evaluate(async () => {
    const s = JSON.parse(sessionStorage.getItem('souqly.session') ?? '{}') as { token?: string };
    const h = { Authorization: `Bearer ${s.token}` };
    const lines = ((await (await fetch('/api/cart', { headers: h })).json()) as { cart: { lines: { productId: number }[] } }).cart.lines;
    for (const l of lines) await fetch(`/api/cart/items/${l.productId}`, { method: 'DELETE', headers: h });
  });
}
async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

test.skip(!ENV.DEMO_SHOPPER_PASSWORD || !ENV.DEMO_MERCHANT_PASSWORD, 'DEMO_* not set in frontend/.env.local');

test('shopper buys (keyboard, LTR) → merchant fulfils → decline (keyboard, RTL) changes nothing → restore', async ({ browser }) => {
  test.setTimeout(420_000);
  mkdirSync(OUT, { recursive: true });
  const s0 = dbState();
  expect(s0.orderStatus['S201-00000001']).toBe('fulfilled');
  expect(s0.gapFree).toBe(true);
  const snapFile = join(OUT, 'snapshot.json');
  run(['scripts/demo-snapshot.ts', 'save', snapFile]);
  const log: string[] = [];
  const rings: string[] = [];
  let restored = false;

  const shopper = async (lang: 'en' | 'ar') => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang === 'ar' ? 'ar' : 'en-US', reducedMotion: 'reduce' });
    await ctx.route('**/api/**', (r) => {
      const req = r.request();
      if (req.method() === 'GET') return r.continue();
      return ALLOWED_WRITES.some((re) => re.test(new URL(req.url()).pathname)) ? r.continue() : r.abort();
    });
    await ctx.addInitScript(([l]) => {
      localStorage.setItem('souqly.lang', l!);
      localStorage.setItem('souqly.theme', l === 'ar' ? 'dark' : 'light');
      localStorage.setItem('souqly.hud', l === 'ar' ? '1' : '0'); // the decline switch lives in the HUD's demo box
    }, [lang]);
    return ctx;
  };
  const T = {
    en: { add: 'Add to cart', cart: /^Cart/, checkout: 'Check out', cont: 'Continue', place: 'Place order', demo: 'Demo mode', decline: 'Simulate a declined payment', city: 'City' },
    ar: { add: 'أضف إلى السلة', cart: /^السلة/, checkout: 'إتمام الشراء', cont: 'متابعة', place: 'تأكيد الطلب', demo: 'وضع العرض', decline: 'محاكاة رفض الدفع', city: 'المدينة' },
  };

  /** keyboard-only: sign in, open a product from the store page, add it, open the drawer, go to checkout, fill shipping, payment, review */
  const toReview = async (page: Page, lang: 'en' | 'ar', product: string) => {
    const t = T[lang];
    await page.goto(`/login?store=${DEMO}`);
    // the store from ?store= resolves after the store list loads; until then the submit button is disabled
    // ("Pick a store first") and Enter submits nothing
    await expect(page.locator('main form button[type=submit]')).toBeEnabled({ timeout: 30_000 });
    await tabTo(page, page.locator('main input[type=email]'));
    rings.push(`${lang} email input: ${await focusRing(page)}`);
    await page.keyboard.type(ENV.DEMO_SHOPPER_EMAIL!);
    await page.keyboard.press('Tab');
    await page.keyboard.type(ENV.DEMO_SHOPPER_PASSWORD!);
    const signedIn = page.waitForResponse((r) => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST');
    await page.keyboard.press('Enter'); // Enter in the password field submits the form
    expect((await signedIn).status(), 'shopper sign-in').toBe(200);
    await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
    await clearCart(page);
    await page.goto(`/s/${DEMO}`);
    const link = page.locator('main article h3 a', { hasText: product }).first();
    await tabTo(page, link);
    rings.push(`${lang} product link: ${await focusRing(page)}`);
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/p\/\d+$/);
    const add = page.getByRole('button', { name: t.add, exact: true });
    await tabTo(page, add);
    rings.push(`${lang} add to cart: ${await focusRing(page)}`);
    const added = page.waitForResponse((r) => /\/api\/cart\/items/.test(r.url()) && r.request().method() !== 'GET');
    await page.keyboard.press('Enter');
    expect((await added).ok(), 'add to cart').toBe(true);
    await expect(page.locator('[data-cart-live]')).not.toBeEmpty({ timeout: 15_000 }); // the count is announced
    log.push(`${lang}: cart live region said "${(await page.locator('[data-cart-live]').textContent())?.trim()}"`);
    const cartBtn = page.locator('header').getByRole('button', { name: t.cart }).first();
    await tabTo(page, cartBtn, true);
    await page.keyboard.press('Enter');
    const go = page.getByRole('dialog').getByRole('link', { name: t.checkout });
    await tabTo(page, go);
    await page.keyboard.press('Enter');
    await page.waitForURL('**/checkout');
    await tabTo(page, page.getByLabel(t.city));
    await page.keyboard.type(lang === 'ar' ? 'الخليل' : 'Hebron');
    await page.keyboard.press('Enter'); // submits the shipping step
    await expect(page.locator('main input[type=radio]').first()).toBeVisible();
    await tabTo(page, page.locator('main form button[type=submit]'));
    await page.keyboard.press('Enter'); // → review
    await expect(page.locator('main dl').first()).toBeVisible({ timeout: 30_000 });
  };

  try {
    // ---- 1. buy, keyboard only, English ----
    const c1 = await shopper('en');
    const p1 = await c1.newPage();
    await toReview(p1, 'en', 'Demo Desk Lamp');
    await shot(p1, 'en-review-keyboard');
    const placed = p1.waitForResponse((r) => r.url().endsWith('/api/checkout') && r.request().method() === 'POST');
    await tabTo(p1, p1.getByRole('button', { name: T.en.place }));
    rings.push(`en place order: ${await focusRing(p1)}`);
    await p1.keyboard.press('Enter');
    const res = await placed;
    expect(res.status(), 'order placed').toBe(201);
    const order = ((await res.json()) as { order: { order_number: string; id: number; total: string } }).order;
    log.push(`1. shopper (keyboard, en): POST /checkout → 201 ${order.order_number}, total ${order.total} · Server-Timing \`${res.headers()['server-timing'] ?? ''}\``);
    await p1.waitForURL(`**/orders/success/${order.order_number}`);
    await expect(p1.locator('main')).toContainText(order.order_number);
    await shot(p1, 'en-success');
    await c1.close();
    const s1 = dbState();
    expect(s1.orders).toBe(s0.orders + 1);
    expect(s1.orderStatus[order.order_number]).toBe('paid');
    expect(s1.gapFree).toBe(true);

    // ---- 2. the merchant fulfils it ----
    const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
    await c2.route('**/api/**', (r) => {
      const req = r.request();
      if (req.method() === 'GET') return r.continue();
      return ALLOWED_WRITES.some((re) => re.test(new URL(req.url()).pathname)) ? r.continue() : r.abort();
    });
    await c2.addInitScript(() => localStorage.setItem('souqly.lang', 'en'));
    const p2 = await c2.newPage();
    await p2.goto(`/login?as=merchant&store=${DEMO}`);
    await p2.locator('main input[type=email]').fill(ENV.DEMO_MERCHANT_EMAIL!);
    await p2.locator('main input[type=password]').fill(ENV.DEMO_MERCHANT_PASSWORD!);
    await p2.locator('main form button[type=submit]').click();
    await p2.waitForURL('**/merchant');
    await p2.goto('/merchant/orders?status=paid');
    const row = p2.locator(`tr[data-order="${order.order_number}"]`);
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.getByRole('button').first().click();
    const sheet = p2.locator(`[role=dialog] [data-order="${order.order_number}"]`);
    await expect(sheet.locator('[data-transition]')).toHaveCount(3, { timeout: 30_000 });
    const patched = p2.waitForResponse((r) => /\/api\/merchant\/orders\/\d+\/status$/.test(r.url()));
    await sheet.locator('[data-transition="fulfilled"]').click();
    const pr = await patched;
    expect(pr.status()).toBe(200);
    log.push(`2. merchant201: PATCH /merchant/orders/${order.id}/status → 200 ${JSON.stringify(((await pr.json()) as { change: unknown }).change)} · Server-Timing \`${pr.headers()['server-timing'] ?? ''}\``);
    await expect(sheet.locator('[data-transition]')).toHaveCount(2);
    await shot(p2, 'en-merchant-fulfilled');
    await c2.close();
    const s2 = dbState();
    expect(s2.orderStatus[order.order_number]).toBe('fulfilled');

    // ---- 3. decline, keyboard only, Arabic (RTL) ----
    const c3 = await shopper('ar');
    const p3 = await c3.newPage();
    await toReview(p3, 'ar', 'Demo Ceramic Mug');
    const cartBefore = await p3.evaluate(async () => {
      const s = JSON.parse(sessionStorage.getItem('souqly.session') ?? '{}') as { token?: string };
      const r = await fetch('/api/cart', { headers: { Authorization: `Bearer ${s.token}` } });
      return ((await r.json()) as { cart: { lines: { productId?: number; product_id?: number; qty: number }[] } }).cart.lines;
    });
    const s3a = dbState();
    await tabTo(p3, p3.getByRole('button', { name: T.ar.demo }));
    await p3.keyboard.press('Enter');
    await tabTo(p3, p3.getByRole('switch', { name: T.ar.decline }));
    await p3.keyboard.press('Space');
    await expect(p3.getByRole('switch', { name: T.ar.decline })).toBeChecked();
    const declined = p3.waitForResponse((r) => r.url().endsWith('/api/checkout') && r.request().method() === 'POST');
    await tabTo(p3, p3.getByRole('button', { name: T.ar.place }), true);
    rings.push(`ar place order: ${await focusRing(p3)}`);
    await p3.keyboard.press('Enter');
    const d = await declined;
    expect(d.status(), 'simulated decline').toBe(402);
    log.push(`3. shopper (keyboard, ar): POST /checkout (simulate decline) → 402 ${((await d.json()) as { error?: { code?: string } }).error?.code ?? ''} · Server-Timing \`${d.headers()['server-timing'] ?? ''}\``);
    await expect(p3.locator('main [role=alert]')).toBeVisible();
    await expect(p3.locator('section[aria-live]').first()).toBeAttached(); // toasts are announced (sonner region)
    await shot(p3, 'ar-declined');
    const cartAfter = await p3.evaluate(async () => {
      const s = JSON.parse(sessionStorage.getItem('souqly.session') ?? '{}') as { token?: string };
      const r = await fetch('/api/cart', { headers: { Authorization: `Bearer ${s.token}` } });
      return ((await r.json()) as { cart: { lines: { productId?: number; product_id?: number; qty: number }[] } }).cart.lines;
    });
    expect(cartAfter, 'cart unchanged by the decline').toEqual(cartBefore);
    const s3b = dbState();
    expect(comparable(s3b), 'database unchanged by the decline').toEqual(comparable(s3a));
    log.push(`   cart before = after: ${JSON.stringify(cartAfter)}; demo-state before = after (orders ${s3b.orders}, next_seq ${s3b.nextSeq}, payments ${JSON.stringify(s3b.payments)})`);
    await clearCart(p3); // leave the cart empty again (the decline kept it on purpose)
    await c3.close();

    // ---- 4. restore ----
    run(['scripts/demo-snapshot.ts', 'restore', snapFile]);
    restored = true;
    const s4 = dbState();
    expect(comparable(s4), 'back to the snapshot').toEqual(comparable(s0));
    expect(s4.gapFree).toBe(true);

    writeFileSync(join(OUT, 'state_0_before.json'), `${JSON.stringify(s0, null, 2)}\n`);
    writeFileSync(join(OUT, 'state_1_after_order.json'), `${JSON.stringify(s1, null, 2)}\n`);
    writeFileSync(join(OUT, 'state_2_after_fulfil.json'), `${JSON.stringify(s2, null, 2)}\n`);
    writeFileSync(join(OUT, 'state_3_after_decline.json'), `${JSON.stringify(s3b, null, 2)}\n`);
    writeFileSync(join(OUT, 'state_4_after_restore.json'), `${JSON.stringify(s4, null, 2)}\n`);
    writeFileSync(
      join(OUT, 'report.md'),
      [
        '# Journey on store 201: buy (keyboard, LTR) → fulfil → decline (keyboard, RTL) → restore',
        '',
        `Run ${new Date().toISOString()} · demo build (vite build --mode demo) on vite preview · backend on the dev machine, MySQL through the SSH tunnel.`,
        'The shopper steps use the keyboard only (Tab / Shift+Tab / Enter / Space / typing); the merchant step uses the mouse.',
        '',
        ...log.map((l) => (l.startsWith('   ') ? l : `- ${l}`)),
        '',
        '## Database (backend/scripts/demo-state.ts, store_id = 201)',
        '',
        '| state | orders | numbers → status | next_seq | payments | lamp / mug stock | gap-free |',
        '|---|---|---|---|---|---|---|',
        ...([['0 before', s0], ['1 after the order', s1], ['2 after fulfil', s2], ['3 after the decline', s3b], ['4 after restore', s4]] as const).map(
          ([n, s]) => `| ${n} | ${s.orders} | ${Object.entries(s.orderStatus).map(([k, v]) => `${k} ${v}`).join(', ')} | ${s.nextSeq} | ${JSON.stringify(s.payments)} | ${s.stock['DEMO-0007']} / ${s.stock['DEMO-0008']} | ${s.gapFree} |`,
        ),
        '',
        '- The decline left the database exactly as it was before the attempt (state 3 = the state right before it), and the cart the same.',
        '- After the restore everything equals state 0: the journey\'s order, payment, events and stock change are gone, next_seq is back,',
        '  numbering is gap-free (assertGapFree), and S201-00000001 is still fulfilled.',
        '',
        '## Focus ring on the focused element (keyboard steps)',
        '',
        ...rings.map((r) => `- ${r}`),
        '',
        'Screenshots: evidence/frontend/screenshots/f5/journey/.',
        '',
      ].join('\n'),
    );
    expect(rings.every((r) => r.endsWith('true')), 'every keyboard stop shows a focus ring').toBe(true);
  } finally {
    if (!restored) run(['scripts/demo-snapshot.ts', 'restore', snapFile]);
  }
});
