// Builds evidence/frontend/timings.md: every page of the app in one table, from the per-phase files the read-only
// suites write (timings-f1..f4.md, medians of 5 loads), plus the write calls measured in the journey-201 run.
// Run after the suites: node e2e/timings-summary.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../evidence/frontend');
const phases = [
  ['F1', 'shop: browse', 'timings-f1.md'],
  ['F2', 'shop: account and cart', 'timings-f2.md'],
  ['F3', 'merchant', 'timings-f3.md'],
  ['F4', 'admin', 'timings-f4.md'],
];

const rows = [];
const measured = [];
for (const [phase, area, file] of phases) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  measured.push(`${phase} ${/Measured (\S+)/.exec(text)?.[1] ?? '?'}`);
  for (const line of text.split('\n')) {
    // page rows only: | page | `path` | server | db | content | target | met |
    const c = line.split('|').map((s) => s.trim());
    if (c.length < 8 || !c[2]?.startsWith('`') || !/^\d/.test(c[3] ?? '')) continue;
    rows.push(`| ${phase} | ${area} | ${c[1]} | ${c[2]} | ${c[3]} | ${c[4]} | ${c[5]} | ${c[6]} | ${c[7]} |`);
  }
}

// write calls (one run each, not medians): journey-201 report lines with Server-Timing
const writes = [];
const journey = join(ROOT, 'journey-201/report.md');
if (existsSync(journey)) {
  for (const line of readFileSync(journey, 'utf8').split('\n')) {
    const m = /^- \d\. ([^:]+): (POST|PATCH) (\S+).*?→ (\d{3})[^`]*`db;dur=([\d.]+)[^`]*total;dur=([\d.]+)`/.exec(line);
    if (m) writes.push(`| ${m[1]} | \`${m[2]} ${m[3]}\` | ${m[4]} | ${m[6]} | ${m[5]} |`);
  }
}

const met = rows.filter((r) => r.trimEnd().endsWith('| met |')).length;
const md = [
  '# Page timings — every page of the final build (F5)',
  '',
  `Production build on \`vite preview\`, real API through its proxy, backend on the dev machine and MySQL through the SSH tunnel (about 100 ms per DB round trip is inside every number). Medians of 5 full loads per page. Measured: ${measured.join(' · ')}.`,
  '',
  '- **server ms**: the slowest API call of the page, from its `Server-Timing: total` header (the number the DB Insight HUD shows). Dashboards: the main call.',
  '- **db ms**: `Server-Timing: db` of that call. **content ms**: navigation start → the real content on screen (client side).',
  '- **target**: the grading targets (spec §6), compared with the server time like the HUD dot.',
  '- The per-call breakdown of every page is in the phase files: timings-f1.md … timings-f4.md.',
  '',
  `**${met} / ${rows.length} pages meet their target.**`,
  '',
  '| phase | area | page | path | server ms | db ms | content ms | target ms | |',
  '|---|---|---|---|---|---|---|---|---|',
  ...rows,
  '',
  '## Writes (store 201, one run each: journey-201/report.md)',
  '',
  '| step | call | status | server ms | db ms |',
  '|---|---|---|---|---|',
  ...writes,
  '',
];
writeFileSync(join(ROOT, 'timings.md'), md.join('\n'));
console.log(`timings.md: ${rows.length} pages (${met} met), ${writes.length} writes`);
