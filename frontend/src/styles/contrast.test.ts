// WCAG AA for every text/background pair the UI uses, in BOTH themes, read from the real token file.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8');
function block(selector: string): Record<string, string> {
  const m = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no ${selector} block`);
  return Object.fromEntries([...m[1]!.matchAll(/--([\w-]+):\s*([\d.]+ [\d.]+% [\d.]+%);/g)].map((x) => [x[1]!, x[2]!]));
}
function rgb(hsl: string): [number, number, number] {
  const [h, s, l] = hsl.split(' ').map((v) => parseFloat(v)) as [number, number, number];
  const S = s / 100, L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
const lum = (c: [number, number, number]) => {
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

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
  ['primary', 'background', 4.5], // links
  ['primary', 'card', 4.5],
  ['destructive', 'background', 4.5], // inline error text
  ['success', 'card', 4.5],
  ['admin', 'card', 4.5],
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
