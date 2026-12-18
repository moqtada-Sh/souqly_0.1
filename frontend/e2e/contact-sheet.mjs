// Builds evidence/frontend/screenshots/grid-<page>.png: the 8 variants of each page side by side.
import { chromium } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../evidence/frontend/screenshots');
const cells = ['en', 'ar'].flatMap((l) => ['light', 'dark'].flatMap((t) => ['desktop', 'mobile'].map((v) => `${l}-${t}-${v}`)));
const pages = [...new Set(cells.flatMap((c) => (existsSync(join(OUT, c)) ? readdirSync(join(OUT, c)) : [])))].map((f) => f.replace(/\.png$/, ''));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
for (const p of pages) {
  const img = (c) => {
    const f = join(OUT, c, `${p}.png`);
    return existsSync(f) ? `data:image/png;base64,${readFileSync(f).toString('base64')}` : '';
  };
  const fig = (c) => `<figure><figcaption>${c}</figcaption><img class="${c.endsWith('mobile') ? 'm' : 'd'}" src="${img(c)}"></figure>`;
  await page.setContent(`<!doctype html><style>
    body{margin:0;padding:28px;background:#ddd8cf;font:600 15px system-ui;color:#222}
    h1{margin:0 0 18px;font-size:22px} .row{display:flex;gap:18px;align-items:flex-start;margin-bottom:22px}
    figure{margin:0} figcaption{margin:0 0 6px} img{display:block;border-radius:10px;box-shadow:0 2px 12px #0003;object-fit:cover;object-position:top}
    img.d{width:560px;height:350px} img.m{width:162px;height:350px}
  </style><h1>F0 · ${p}</h1>
  ${['en', 'ar'].map((l) => `<div class="row">${['light', 'dark'].flatMap((t) => [fig(`${l}-${t}-desktop`), fig(`${l}-${t}-mobile`)]).join('')}</div>`).join('')}`);
  await page.screenshot({ path: join(OUT, `grid-${p}.png`), fullPage: true });
  console.log(`grid-${p}.png`);
}
await browser.close();
