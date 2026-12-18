#!/usr/bin/env node
// RTL guard: fails on physical (left/right) layout utilities or CSS properties in src/. Use logical ones instead:
// ms-/me-/ps-/pe-/start-/end-/border-s/border-e/rounded-s/rounded-e/text-start/text-end, margin-inline-start, …
// A line that truly needs a physical side (e.g. a Radix `side` prop computed from the direction) can carry the
// comment `logical-ok` with the reason.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CLASS = new RegExp(
  String.raw`(?<![\w-])-?(?:ml|mr|pl|pr|left|right|scroll-m[lr]|scroll-p[lr]|border-[lr]|rounded-(?:[lr]|tl|tr|bl|br))-[\w\[\]./%#()-]+` +
    String.raw`|(?<![\w-])(?:text-left|text-right|float-left|float-right|clear-left|clear-right|border-l|border-r|rounded-l|rounded-r)(?![\w-])`,
  'g',
);
const CSS = /\b(?:margin|padding|border)-(?:left|right)\b|(?<![\w-])(?:left|right)\s*:/g;

const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p);
  }
})(ROOT);

const hits = [];
for (const f of files) {
  readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (line.includes('logical-ok')) return;
      const re = f.endsWith('.css') ? CSS : CLASS;
      for (const m of line.matchAll(re)) hits.push(`${relative(ROOT, f)}:${i + 1}  ${m[0]}`);
    });
}
if (hits.length) {
  console.error(`Physical left/right found (use logical properties for RTL):\n  ${hits.join('\n  ')}`);
  process.exit(1);
}
console.log(`logical properties: OK (${files.length} files checked)`);
