// Builds evidence/frontend/screenshots/report-grid.png: one sheet for the report with the final screens of F1–F5
// (12 desktop screens, then 6 phone screens), each labelled with phase, page, language and theme.
// Run after the screenshot suites: node e2e/report-grid.mjs
import { chromium } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHOTS = resolve(dirname(fileURLToPath(import.meta.url)), '../../evidence/frontend/screenshots');

const desktop = [
  ['F1', 'Home', 'f1/home/en-light-desktop'],
  ['F1', 'Store', 'f1/store/ar-dark-desktop'],
  ['F1', 'Product', 'f1/product/en-light-desktop'],
  ['F1', 'Search, all stores', 'f1/search/ar-dark-desktop'],
  ['F2', 'Cart drawer', 'f2/cart-drawer/en-light-desktop'],
  ['F2', 'Checkout · payment', 'f2/checkout-payment/ar-dark-desktop'],
  ['F2', 'Checkout · review', 'f2/checkout-review/en-light-desktop'],
  ['F3', 'Merchant dashboard (store 1)', 'f3/dashboard-store1/en-light-desktop'],
  ['F3', 'Merchant products', 'f3/products/ar-dark-desktop'],
  ['F3', 'Order sheet', 'f3/order-sheet/en-light-desktop'],
  ['F4', 'Admin · GMV report', 'f4/report/en-light-desktop'],
  ['F4', 'Admin · health', 'f4/health/ar-dark-desktop'],
];
const mobile = [
  ['F1', 'Home', 'f1/home/ar-dark-mobile'],
  ['F1', 'Product', 'f1/product/en-light-mobile'],
  ['F2', 'Checkout', 'f2/checkout-shipping/ar-dark-mobile'],
  ['F3', 'Dashboard', 'f3/dashboard/en-light-mobile'],
  ['F3', 'Products', 'f3/products/ar-dark-mobile'],
  ['F4', 'GMV report', 'f4/report/en-light-mobile'],
];
const extra = [['F5', 'Keyboard-only checkout, declined (HUD open)', 'f5/journey/ar-declined', 'Arabic · dark']];

const src = (p) => {
  const f = join(SHOTS, `${p}.png`);
  if (!existsSync(f)) throw new Error(`missing ${f}`);
  return `data:image/png;base64,${readFileSync(f).toString('base64')}`;
};
const variant = (p) => {
  const v = p.split('/').pop();
  return `${v.startsWith('ar') ? 'Arabic' : 'English'} · ${v.includes('dark') ? 'dark' : 'light'}`;
};
const fig = ([phase, title, p, label], cls) =>
  `<figure class="${cls}"><figcaption><b>${phase}</b> ${title} <span>${label ?? variant(p)}</span></figcaption><img src="${src(p)}"></figure>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2000, height: 1000 } });
await page.setContent(`<!doctype html><style>
  body{margin:0;padding:36px 40px;background:#e9ebe6;font:500 15px system-ui,sans-serif;color:#1b2233}
  h1{margin:0;font-size:26px} p.sub{margin:6px 0 26px;color:#4b5468}
  .grid{display:grid;gap:22px 20px}
  .d{grid-template-columns:repeat(4,1fr)} .m{grid-template-columns:repeat(6,1fr);margin-top:30px} .x{grid-template-columns:1fr 2fr;margin-top:30px}
  figure{margin:0} figcaption{margin:0 0 7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  figcaption b{display:inline-block;min-width:26px;margin-inline-end:6px;padding:1px 6px;border-radius:6px;background:#1b2233;color:#fff;font-size:12px;text-align:center}
  figcaption span{color:#5d667a;font-size:13px;margin-inline-start:6px}
  img{display:block;width:100%;border-radius:10px;box-shadow:0 1px 3px #0002,0 4px 16px #0001;object-fit:cover;object-position:top}
  .d img{aspect-ratio:16/10} .m img{aspect-ratio:390/760} .x img{aspect-ratio:16/10}
  h2{margin:34px 0 14px;font-size:17px;color:#4b5468;font-weight:600}
</style>
<h1>Souqly — final screens (F1–F5)</h1>
<p class="sub">Production build on vite preview, real API (MySQL 8.4, 68M rows). English and Arabic (RTL), light and dark, desktop 1440 px and phone 390 px.</p>
<div class="grid d">${desktop.map((d) => fig(d, '')).join('')}</div>
<h2>Phone (390 px)</h2>
<div class="grid m">${mobile.map((d) => fig(d, '')).join('')}</div>
<div class="grid x">${extra.map((d) => fig(d, '')).join('')}</div>`);
await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
await page.screenshot({ path: join(SHOTS, 'report-grid.png'), fullPage: true });
await browser.close();
console.log('report-grid.png');
