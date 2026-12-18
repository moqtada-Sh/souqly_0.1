// Prints the WCAG contrast of every UI pair (same list and token source as src/styles/contrast.test.ts).
import { readFileSync } from 'node:fs';
import { contrast } from '../../frontend/src/lib/contrast.ts';
const css = readFileSync(new URL('../../frontend/src/styles/index.css', import.meta.url), 'utf8');
const block = (sel: string) => Object.fromEntries([...new RegExp(`${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css)![1]!.matchAll(/--([\w-]+):\s*([\d.]+ [\d.]+% [\d.]+%);/g)].map((x) => [x[1]!, x[2]!]));
const src = readFileSync(new URL('../../frontend/src/styles/contrast.test.ts', import.meta.url), 'utf8');
const pairs = [...src.matchAll(/\['([\w-]+)', '([\w-]+)', ([\d.]+)\]/g)].map((m) => [m[1]!, m[2]!, +m[3]!] as const);
const L = block(':root'), D = { ...L, ...block('.dark') };
console.log('| text | background | min | light | dark |\n|---|---|---|---|---|');
for (const [f, b, min] of pairs) console.log(`| ${f} | ${b} | ${min} | ${contrast(L[f], L[b]).toFixed(2)} | ${contrast(D[f], D[b]).toFixed(2)} |`);
