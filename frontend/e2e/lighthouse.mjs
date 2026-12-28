// Lighthouse on the production build (vite preview :4173, real API through its proxy): public pages, mobile
// (Lighthouse default: Moto G Power, simulated slow 4G) and desktop preset. Scores and key metrics per page into
// evidence/frontend/lighthouse/<phase>/summary.md (+ one JSON per run, without the screenshots).
//   npm run build && npx vite preview --port 4173 &   then   node e2e/lighthouse.mjs before|after
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const phase = process.argv[2] ?? 'after';
const OUT = resolve(HERE, `../../evidence/frontend/lighthouse/${phase}`);
mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:4173';
const api = await (await fetch(`${BASE}/api/stores/souqly-demo-store/products?page=1`)).json();
const PAGES = [
  ['home', '/'],
  ['store', '/s/souqly-demo-store'],
  ['product', `/s/souqly-demo-store/p/${api.products[0].id}`],
  ['search', '/search?q=lamp'],
  ['login', '/login'],
  ['cart', '/cart'],
];
const CATS = ['performance', 'accessibility', 'best-practices'];
const rows = [];
for (const form of ['mobile', 'desktop']) {
  for (const [name, path] of PAGES) {
    const file = join(OUT, `${name}-${form}.json`);
    const args = ['-y', 'lighthouse@12', BASE + path, '--quiet', '--chrome-flags=--headless=new', `--only-categories=${CATS.join(',')}`, '--output=json', `--output-path=${file}`];
    if (form === 'desktop') args.push('--preset=desktop');
    execFileSync('npx', args, { stdio: 'ignore', shell: true, env: { ...process.env, CHROME_PATH: chromium.executablePath() } });
    const j = JSON.parse(readFileSync(file, 'utf8'));
    delete j.audits['final-screenshot'];
    delete j.audits['screenshot-thumbnails'];
    delete j.fullPageScreenshot;
    writeFileSync(file, JSON.stringify(j));
    const a = (id) => j.audits[id]?.displayValue ?? '';
    const s = Object.fromEntries(CATS.map((c) => [c, Math.round((j.categories[c]?.score ?? 0) * 100)]));
    rows.push({ form, name, ...s, lcp: a('largest-contentful-paint'), cls: a('cumulative-layout-shift'), tbt: a('total-blocking-time'), fcp: a('first-contentful-paint') });
    console.log(form, name, CATS.map((c) => s[c]).join(' / '));
  }
}
const md = [
  `# Lighthouse ${phase} (${new Date().toISOString().slice(0, 16)}Z)`,
  '',
  'Production build (vite preview), real API through the tunnel. Lighthouse 12; mobile = default (simulated slow 4G, 4x CPU), desktop = --preset=desktop. One run per page.',
  '',
  '| Form | Page | Performance | Accessibility | Best practices | FCP | LCP | TBT | CLS |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ...rows.map((r) => `| ${r.form} | ${r.name} | ${r.performance} | ${r.accessibility} | ${r['best-practices']} | ${r.fcp} | ${r.lcp} | ${r.tbt} | ${r.cls} |`),
  '',
];
writeFileSync(join(OUT, 'summary.md'), md.join('\n'));
console.log(`written ${join(OUT, 'summary.md')}`);
