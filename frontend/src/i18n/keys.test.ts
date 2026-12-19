// Every literal i18n key the code passes to t() exists in both languages (base strings + area bundles).
// Catches a raw "checkout.paysNow" on screen. Keys built at runtime (template literals) are not checked here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ar from './ar.json';
import en from './en.json';
import adminAr from './areas/admin.ar.json';
import adminEn from './areas/admin.en.json';
import merchantAr from './areas/merchant.ar.json';
import merchantEn from './areas/merchant.en.json';

type Tree = { [k: string]: unknown };
const merge = (...trees: Tree[]): Tree => {
  const out: Tree = {};
  for (const t of trees)
    for (const [k, v] of Object.entries(t))
      out[k] = v && typeof v === 'object' && out[k] && typeof out[k] === 'object' ? merge(out[k] as Tree, v as Tree) : v;
  return out;
};
const has = (tree: Tree, key: string): boolean => {
  const parts = key.split('.');
  const last = parts.pop()!;
  let node: unknown = tree;
  for (const p of parts) node = node && typeof node === 'object' ? (node as Tree)[p] : undefined;
  if (!node || typeof node !== 'object') return false;
  const n = node as Tree;
  // a leaf, an object (returnObjects), or a plural family (key_one, key_other, …)
  return last in n || Object.keys(n).some((k) => k.startsWith(`${last}_`));
};

const SRC = join(__dirname, '..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}

// t('a.b'), t("a.b"), i18n.t('a.b'), and quoted keys inside a t(cond ? 'a.b' : 'c.d') call on one line
const KEY = /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9_]+)+$/;
function keysIn(code: string): string[] {
  const keys = new Set<string>();
  for (const m of code.matchAll(/\bt\(([^()]*?(?:\([^()]*\)[^()]*?)*)\)/g)) {
    const args = m[1]!;
    const first = args.split(/,(?![^{]*\})/)[0]!; // the key argument, not the options object
    for (const q of first.matchAll(/'([^'`$]+)'|"([^"`$]+)"/g)) {
      const k = q[1] ?? q[2]!;
      if (KEY.test(k)) keys.add(k);
    }
  }
  return [...keys];
}

describe('i18n keys used in the code', () => {
  const EN = merge(en as Tree, merchantEn as Tree, adminEn as Tree);
  const AR = merge(ar as Tree, merchantAr as Tree, adminAr as Tree);
  const used = new Map<string, string>();
  for (const f of files(SRC)) for (const k of keysIn(readFileSync(f, 'utf8'))) used.set(k, f.slice(SRC.length + 1));

  it('finds the keys (sanity)', () => {
    expect(used.size).toBeGreaterThan(200);
    expect(used.has('checkout.paysNow')).toBe(true);
  });
  it('exist in English', () => {
    expect([...used].filter(([k]) => !has(EN, k)).map(([k, f]) => `${k} (${f})`)).toEqual([]);
  });
  it('exist in Arabic', () => {
    expect([...used].filter(([k]) => !has(AR, k)).map(([k, f]) => `${k} (${f})`)).toEqual([]);
  });
});
