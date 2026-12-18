// WCAG AA for every text/background pair the UI uses, in BOTH themes, read from the real token file.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8');
function block(selector: string): Record<string, string> {
  const m = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no ${selector} block`);
  return Object.fromEntries([...m[1]!.matchAll(/--([\w-]+):\s*([\d.]+ [\d.]+% [\d.]+%);/g)].map((x) => [x[1]!, x[2]!]));
}
import { contrast } from '@/lib/contrast';

// [text, background, minimum] — 4.5 for body text, 3 for large/bold UI text on solid fills (buttons ≥ 14px semibold
// use 4.5 anyway where we can).
const PAIRS: [string, string, number][] = [
  ['foreground', 'background', 4.5],
  ['foreground', 'card', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'card', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['primary-foreground', 'primary', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['secondary-foreground', 'secondary', 4.5],
  ['success-foreground', 'success', 4.5],
  ['warning-foreground', 'warning', 4.5],
  ['destructive-foreground', 'destructive', 4.5],
  ['admin-foreground', 'admin', 4.5],
  ['primary', 'background', 4.5], // links on stone
  ['primary', 'card', 4.5], // links on paper
  ['destructive', 'background', 4.5], // tatreez text: errors, "only N left"
  ['destructive', 'card', 4.5],
  ['success', 'card', 4.5],
  ['muted-foreground', 'secondary', 4.5],
  ['sidebar-foreground', 'sidebar', 4.5],
  ['sidebar-active-foreground', 'sidebar-active', 4.5],
  ['foreground', 'popover', 4.5],
];

describe.each([
  ['light', ':root'],
  ['dark', '.dark'],
])('WCAG AA contrast — %s theme', (_name, sel) => {
  const t = block(sel);
  it.each(PAIRS)('%s on %s ≥ %s', (fg, bg, min) => {
    const ratio = contrast(t[fg]!, t[bg]!);
    expect(ratio, `${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
  });
});
