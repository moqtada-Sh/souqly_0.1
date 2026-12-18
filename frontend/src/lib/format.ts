// Formatting for both locales. Latin digits everywhere (numberingSystem 'latn'), so numbers match the evidence.
// Money arrives as a string with 2 decimals: it is only formatted, never used for arithmetic (see cents()).
export type Locale = 'en' | 'ar';

const tag = (l: Locale) => (l === 'ar' ? 'ar-u-nu-latn' : 'en-US');
const cache = new Map<string, Intl.NumberFormat>();
function nf(l: Locale, opts: Intl.NumberFormatOptions) {
  const k = `${l}|${JSON.stringify(opts)}`;
  let f = cache.get(k);
  if (!f) {
    f = new Intl.NumberFormat(tag(l), { numberingSystem: 'latn', ...opts });
    cache.set(k, f);
  }
  return f;
}

/** The amount alone, 2 decimals, Latin digits, grouped: "1234567.05" → "1,234,567.05". Parsed exactly by Intl. */
export function formatAmount(amount: string, l: Locale): string {
  if (!/^-?\d+(\.\d+)?$/.test(amount)) return amount;
  // Intl.NumberFormat.format accepts a decimal string and keeps its exact value (no float math).
  return nf(l, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount as unknown as number);
}

/** One money style in both languages: the ISO code, then the amount ("ILS 3.86", "JOD 42.01"); no symbols. */
export function formatMoney(amount: string, currency: string, l: Locale): string {
  return `${currency} ${formatAmount(amount, l)}`;
}

export function formatNumber(n: number | string, l: Locale, opts: Intl.NumberFormatOptions = {}): string {
  return nf(l, opts).format(typeof n === 'string' ? Number(n) : n);
}

/** Milliseconds for the HUD and badges: "34 ms", "1.2 s". */
export function formatMs(ms: number, l: Locale): string {
  if (ms >= 1000) return `${nf(l, { maximumFractionDigits: 1 }).format(ms / 1000)} s`;
  return `${nf(l, { maximumFractionDigits: ms < 10 ? 1 : 0 }).format(ms)} ms`;
}

/** Integer cents from an API money string, for the one allowed computation (free-shipping progress). */
export function cents(amount: string): number {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) return NaN;
  const v = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -v : v;
}

/** API dates are UTC "YYYY-MM-DD HH:MM:SS". */
export function parseUtc(s: string): Date {
  return new Date(`${s.replace(' ', 'T')}${s.endsWith('Z') ? '' : 'Z'}`);
}

export function formatDate(s: string, l: Locale, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) {
  return new Intl.DateTimeFormat(tag(l), { numberingSystem: 'latn', ...opts }).format(parseUtc(s));
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86400], ['month', 30 * 86400], ['week', 7 * 86400], ['day', 86400], ['hour', 3600], ['minute', 60],
];
export function formatRelative(s: string, l: Locale, now: Date = new Date()): string {
  const diff = (parseUtc(s).getTime() - now.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(tag(l), { numeric: 'auto' });
  for (const [u, sec] of UNITS) if (Math.abs(diff) >= sec) return rtf.format(Math.round(diff / sec), u);
  return rtf.format(Math.round(diff), 'second');
}
