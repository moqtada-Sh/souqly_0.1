// WRITE suite, store 201 only (approved: F3 starts with the merchant fulfilling the real demo order).
// merchant201 signs in through the Merchant tab, opens the kept order of the checkout-201 run on the orders page,
// sees only the moves in `allowed` (paid → fulfilled / cancelled / refunded) and marks it fulfilled.
// Database state before and after (backend/scripts/demo-state.ts, store_id = 201): only that order's status
// changes; orders, numbers, payments and stock stay the same. Writes allowed out of the browser: sign-in and
// PATCH /merchant/orders/:id/status. Anything else is aborted.
//   npx playwright test --project=merchant-201
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = resolve(HERE, '../../backend');
const OUT = resolve(HERE, '../../evidence/frontend/merchant-201');
const SHOTS = resolve(HERE, '../../evidence/frontend/screenshots/f3');
const ALLOWED_WRITES = [/\/api\/auth\/login$/, /\/api\/merchant\/orders\/\d+\/status$/];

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
}
function dbState(): DbState {
  const out = execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'scripts/demo-state.ts'], {
    cwd: BACKEND,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  return JSON.parse(out) as DbState;
}
async function shot(page: Page, name: string, fullPage = true) {
  mkdirSync(join(SHOTS, name), { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, name, 'en-light-desktop.png'), fullPage });
}

test.skip(!ENV.DEMO_MERCHANT_EMAIL || !ENV.DEMO_MERCHANT_PASSWORD, 'DEMO_MERCHANT_* not set in frontend/.env.local');

test('merchant201 fulfils the real demo order through the UI', async ({ browser }) => {
  test.setTimeout(180_000);
  const before = dbState();
  const target = before.orderNumbers[0];
  expect(target, 'the kept order of the checkout-201 run').toBeTruthy();
  expect(before.orderStatus[target!]).toBe('paid');

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
  await ctx.route('**/api/**', (r) => {
    const req = r.request();
    if (req.method() === 'GET') return r.continue();
    return ALLOWED_WRITES.some((re) => re.test(new URL(req.url()).pathname)) ? r.continue() : r.abort();
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('souqly.lang', 'en');
    localStorage.setItem('souqly.theme', 'light');
    localStorage.setItem('souqly.hud', '1');
  });

  await page.goto('/login?as=merchant&store=souqly-demo-store');
  await page.locator('main input[type=email]').fill(ENV.DEMO_MERCHANT_EMAIL!);
  await page.locator('main input[type=password]').fill(ENV.DEMO_MERCHANT_PASSWORD!);
  await page.locator('main form button[type=submit]').click();
  await page.waitForURL('**/merchant');

  await page.goto('/merchant/orders');
  const row = page.locator(`tr[data-order="${target}"]`);
  await expect(row).toBeVisible({ timeout: 30_000 });
  await shot(page, 'orders-before');
  await row.click();
  const sheet = page.locator(`[role=dialog] [data-order="${target}"]`);
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  // only the moves the API allows from "paid"
  await expect(sheet.locator('[data-transition]')).toHaveCount(3);
  expect(await sheet.locator('[data-transition]').evaluateAll((els) => els.map((e) => e.getAttribute('data-transition')))).toEqual([
    'fulfilled',
    'cancelled',
    'refunded',
  ]);
  await shot(page, 'order-sheet-before', false);

  const res = page.waitForResponse((r) => /\/api\/merchant\/orders\/\d+\/status$/.test(r.url()) && r.request().method() === 'PATCH');
  await sheet.locator('[data-transition="fulfilled"]').click();
  const r = await res;
  expect(r.status()).toBe(200);
  const body = (await r.json()) as { change: { from: string; to: string; restocked: number }; allowed: string[] };
  expect(body.change).toEqual({ from: 'paid', to: 'fulfilled', restocked: 0 });
  expect(body.allowed).toEqual(['shipped', 'refunded']);
  await expect(sheet.locator('[data-transition]')).toHaveCount(2);
  await shot(page, 'order-sheet-after', false);
  await page.keyboard.press('Escape');
  await page.goto('/merchant/orders?status=fulfilled');
  await expect(page.locator(`tr[data-order="${target}"]`)).toBeVisible({ timeout: 30_000 });
  await shot(page, 'orders-after');
  await ctx.close();

  const after = dbState();
  expect(after.orderStatus[target!]).toBe('fulfilled');
  expect(after.orders).toBe(before.orders);
  expect(after.orderNumbers).toEqual(before.orderNumbers);
  expect(after.nextSeq).toBe(before.nextSeq);
  expect(after.payments).toEqual(before.payments);
  expect(after.stock).toEqual(before.stock);

  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'state_before.json'), `${JSON.stringify(before, null, 2)}\n`);
  writeFileSync(join(OUT, 'state_after.json'), `${JSON.stringify(after, null, 2)}\n`);
  writeFileSync(
    join(OUT, 'report.md'),
    [
      '# Merchant fulfils the real demo order (store 201), through the UI',
      '',
      `Run ${new Date().toISOString()} · merchant201 · production build (vite preview) · backend on the dev machine, MySQL through the SSH tunnel.`,
      '',
      `- Order \`${target}\` (kept by the checkout-201 run): \`${before.orderStatus[target!]}\` → \`${after.orderStatus[target!]}\`.`,
      `- The sheet showed exactly the moves in \`allowed\` for paid: fulfilled, cancelled, refunded; after the move: shipped, refunded.`,
      `- PATCH answer: \`${JSON.stringify(body.change)}\` · Server-Timing \`${r.headers()['server-timing'] ?? ''}\`.`,
      `- Unchanged: ${after.orders} order(s), numbers ${JSON.stringify(after.orderNumbers)}, next_seq ${after.nextSeq}, payments ${JSON.stringify(after.payments)}, stock of every demo product.`,
      '- Screenshots: evidence/frontend/screenshots/f3/{orders-before,order-sheet-before,order-sheet-after,orders-after}/.',
      '',
    ].join('\n'),
  );
});
