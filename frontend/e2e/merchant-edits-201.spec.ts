// WRITE suite, store 201 only (approved 19 Dec: try the merchant writes F3 had not exercised, then put them back).
// merchant201, through the UI: "+10" on a low-stock product from the dashboard, a price edit, the visible switch
// off, and a new product from the sheet. Then backend/scripts/demo-snapshot.ts restores the snapshot taken before
// (restoreDemo: deletes the new product, puts stock/price/is_active back, checks the numbering is gap-free).
// Database state (backend/scripts/demo-state.ts, store_id = 201) before, after the writes, and after the restore;
// the kept order S201-00000001 must be untouched throughout. Writes allowed out of the browser: sign-in and the
// product endpoints (POST /merchant/products, PATCH /merchant/products/:id[/stock]). Anything else is aborted.
//   npx playwright test --project=merchant-edits-201
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = resolve(HERE, '../../backend');
const OUT = resolve(HERE, '../../evidence/frontend/merchant-edits-201');
const SHOTS = resolve(HERE, '../../evidence/frontend/screenshots/f3');
const ALLOWED_WRITES = [/\/api\/auth\/login$/, /\/api\/merchant\/products$/, /\/api\/merchant\/products\/\d+(\/stock)?$/];

const RESTOCK_SKU = 'DEMO-0010'; // Demo Last Units Item: stock 5, on the low-stock list
const PRICE_SKU = 'DEMO-0001';
const NEW_PRICE = '19.75';
const HIDE_SKU = 'DEMO-0002';
const NEW_SKU = 'DEMO-E2E-1';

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
/** Everything but maxEventId (a platform-wide number, not the store's). */
const comparable = ({ maxEventId: _m, ...s }: DbState) => s;

async function shot(page: Page, name: string, fullPage = true) {
  mkdirSync(join(SHOTS, name), { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, name, 'en-light-desktop.png'), fullPage });
}
const timing = (h: Record<string, string>) => h['server-timing'] ?? '';

test.skip(!ENV.DEMO_MERCHANT_EMAIL || !ENV.DEMO_MERCHANT_PASSWORD, 'DEMO_MERCHANT_* not set in frontend/.env.local');

test('merchant201 edits the catalogue through the UI, then the snapshot is restored', async ({ browser }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  const before = dbState();
  expect(before.orderStatus['S201-00000001']).toBe('fulfilled');
  expect(before.gapFree).toBe(true);
  expect(before.catalog[NEW_SKU]).toBeUndefined();
  const snapFile = join(OUT, 'snapshot.json');
  run(['scripts/demo-snapshot.ts', 'save', snapFile]);

  const calls: { step: string; method: string; path: string; status: number; serverTiming: string }[] = [];
  let restored = false;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
  try {
    await ctx.route('**/api/**', (r) => {
      const req = r.request();
      if (req.method() === 'GET') return r.continue();
      return ALLOWED_WRITES.some((re) => re.test(new URL(req.url()).pathname)) ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const write = async (step: string, act: () => Promise<unknown>, re: RegExp, method: string, status: number) => {
      const res = page.waitForResponse((r) => re.test(new URL(r.url()).pathname) && r.request().method() === method);
      await act();
      const r = await res;
      calls.push({ step, method, path: new URL(r.url()).pathname, status: r.status(), serverTiming: timing(r.headers()) });
      expect(r.status(), step).toBe(status);
      return r;
    };

    await page.goto('/');
    await page.evaluate(() => {
      localStorage.setItem('souqly.lang', 'en');
      localStorage.setItem('souqly.theme', 'light');
    });
    await page.goto('/login?as=merchant&store=souqly-demo-store');
    await page.locator('main input[type=email]').fill(ENV.DEMO_MERCHANT_EMAIL!);
    await page.locator('main input[type=password]').fill(ENV.DEMO_MERCHANT_PASSWORD!);
    await page.locator('main form button[type=submit]').click();
    await page.waitForURL('**/merchant');

    // 1. dashboard: +10 on the low-stock product
    const restock = page.getByRole('button', { name: 'Add 10 to Demo Last Units Item' });
    await expect(restock).toBeVisible({ timeout: 30_000 });
    await write('+10 from the dashboard', () => restock.click(), /\/api\/merchant\/products\/\d+\/stock$/, 'PATCH', 200);
    await expect(page.getByText('15 left')).toBeVisible();
    await shot(page, 'dashboard-restocked');

    // 2. products: price edit (click, type, Enter)
    await page.goto('/merchant/products');
    await page.getByRole('button', { name: 'Edit the price of Demo Coffee Beans 1kg' }).click();
    const input = page.getByRole('textbox', { name: 'Price' });
    await input.fill(NEW_PRICE);
    await write('price edit', () => input.press('Enter'), /\/api\/merchant\/products\/\d+$/, 'PATCH', 200);

    // 3. products: visible switch off
    const sw = page.getByRole('switch', { name: 'Demo Olive Oil 750ml visible in the store' });
    await write('hide a product', () => sw.click(), /\/api\/merchant\/products\/\d+$/, 'PATCH', 200);
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await shot(page, 'products-edited');

    // 4. new product from the sheet
    await page.getByRole('button', { name: 'New product' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('SKU').fill(NEW_SKU);
    await sheet.getByLabel('Title').fill('Demo E2E Tote Bag');
    await sheet.getByLabel('Category').fill('Fashion');
    await sheet.getByLabel('Price').fill('11.00');
    await sheet.getByLabel('Stock').fill('7');
    await shot(page, 'product-new-filled', false);
    await write('new product', () => sheet.getByRole('button', { name: 'Create product' }).click(), /\/api\/merchant\/products$/, 'POST', 201);
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText(NEW_SKU)).toBeVisible();
    await shot(page, 'products-with-new');

    const after = dbState();
    writeFileSync(join(OUT, 'state_after_writes.json'), `${JSON.stringify(after, null, 2)}\n`);
    expect(after.stock[RESTOCK_SKU]).toBe(before.stock[RESTOCK_SKU]! + 10);
    expect(after.catalog[PRICE_SKU]!.price).toBe(NEW_PRICE);
    expect(after.catalog[HIDE_SKU]!.active).toBe(false);
    expect(after.catalog[NEW_SKU]).toEqual({ price: '11.00', active: true });
    expect(after.stock[NEW_SKU]).toBe(7);
    expect(after.products).toBe(before.products + 1);
    // orders untouched
    expect(after.orders).toBe(before.orders);
    expect(after.orderStatus).toEqual(before.orderStatus);
    expect(after.payments).toEqual(before.payments);
    expect(after.nextSeq).toBe(before.nextSeq);

    run(['scripts/demo-snapshot.ts', 'restore', snapFile]);
    restored = true;
    const back = dbState();
    writeFileSync(join(OUT, 'state_before.json'), `${JSON.stringify(before, null, 2)}\n`);
    writeFileSync(join(OUT, 'state_after_restore.json'), `${JSON.stringify(back, null, 2)}\n`);
    expect(comparable(back)).toEqual(comparable(before));

    const diff = (a: DbState, b: DbState) => {
      const out: string[] = [];
      for (const sku of new Set([...Object.keys(a.stock), ...Object.keys(b.stock)])) {
        if (a.stock[sku] !== b.stock[sku]) out.push(`stock ${sku}: ${a.stock[sku] ?? '—'} → ${b.stock[sku] ?? '—'}`);
        const pa = a.catalog[sku];
        const pb = b.catalog[sku];
        if (pa?.price !== pb?.price) out.push(`price ${sku}: ${pa?.price ?? '—'} → ${pb?.price ?? '—'}`);
        if (pa?.active !== pb?.active) out.push(`active ${sku}: ${pa?.active ?? '—'} → ${pb?.active ?? '—'}`);
      }
      if (a.products !== b.products) out.push(`products: ${a.products} → ${b.products}`);
      return out.length ? out : ['(no difference)'];
    };
    writeFileSync(
      join(OUT, 'report.md'),
      [
        '# Merchant catalogue writes on store 201, through the UI, then restored',
        '',
        `Run ${new Date().toISOString()} · merchant201 · production build (vite preview) · backend on the dev machine, MySQL through the SSH tunnel.`,
        'Writes allowed out of the browser: sign-in, POST /merchant/products, PATCH /merchant/products/:id and /:id/stock (everything else aborted).',
        '',
        '## Calls',
        '',
        '| step | call | status | Server-Timing |',
        '|---|---|---|---|',
        ...calls.map((c) => `| ${c.step} | \`${c.method} ${c.path.replace('/api', '')}\` | ${c.status} | \`${c.serverTiming}\` |`),
        '',
        '## Database (backend/scripts/demo-state.ts, store_id = 201)',
        '',
        '**Before → after the writes**',
        '',
        ...diff(before, after).map((l) => `- ${l}`),
        `- orders ${after.orders} (${JSON.stringify(after.orderStatus)}), payments ${JSON.stringify(after.payments)}, next_seq ${after.nextSeq}: unchanged`,
        '',
        '**Before → after the restore** (`npx tsx scripts/demo-snapshot.ts restore`, i.e. restoreDemo + assertGapFree)',
        '',
        ...diff(before, back).map((l) => `- ${l}`),
        `- gap-free: ${back.gapFree}; S201-00000001 is ${back.orderStatus['S201-00000001']}`,
        '',
        'Files: state_before.json, state_after_writes.json, state_after_restore.json, snapshot.json (what restoreDemo put back).',
        'Screenshots: evidence/frontend/screenshots/f3/{dashboard-restocked,products-edited,product-new-filled,products-with-new}/.',
        '',
      ].join('\n'),
    );
  } finally {
    await ctx.close();
    // never leave the demo catalogue edited, even when an assertion above failed
    if (!restored) run(['scripts/demo-snapshot.ts', 'restore', snapFile]);
  }
});
