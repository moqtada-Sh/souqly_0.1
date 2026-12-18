// Request timings for the performance HUD ("DB Insight"): parsed from Server-Timing and X-Response-Time.
export interface ServerTiming {
  db?: number;
  dbDesc?: string;
  app?: number;
  total?: number;
}
export interface TimingEntry extends ServerTiming {
  id: number;
  at: number;
  method: string;
  path: string;
  status: number;
  requestId?: string;
  clientMs: number;
}

/** `db;dur=205.1;desc="2 queries", app;dur=7.3, total;dur=212.4` → { db: 205.1, dbDesc: '2 queries', app: 7.3, total: 212.4 } */
export function parseServerTiming(header: string | null): ServerTiming {
  const out: ServerTiming = {};
  if (!header) return out;
  for (const part of header.split(',')) {
    const [name, ...params] = part.trim().split(';').map((x) => x.trim());
    let dur: number | undefined;
    let desc: string | undefined;
    for (const p of params) {
      const [k, v = ''] = p.split('=');
      if (k === 'dur') dur = Number(v);
      if (k === 'desc') desc = v.replace(/^"|"$/g, '');
    }
    if (dur === undefined || Number.isNaN(dur)) continue;
    if (name === 'db') {
      out.db = dur;
      if (desc) out.dbDesc = desc;
    } else if (name === 'app') out.app = dur;
    else if (name === 'total') out.total = dur;
  }
  return out;
}

/** "212.4ms" → 212.4 */
export function parseResponseTime(header: string | null): number | undefined {
  const m = header ? /([\d.]+)\s*ms/.exec(header) : null;
  return m ? Number(m[1]) : undefined;
}

const MAX = 25;
let seq = 0;
let entries: TimingEntry[] = [];
const listeners = new Set<() => void>();

export const timings = {
  push(e: Omit<TimingEntry, 'id' | 'at'>) {
    entries = [{ ...e, id: ++seq, at: Date.now() }, ...entries].slice(0, MAX);
    listeners.forEach((l) => l());
  },
  get: () => entries,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  clear() {
    entries = [];
    listeners.forEach((l) => l());
  },
};

/** Grading-sheet target for a request: search and dashboards 2 s, everything else (store pages, checkout) 1 s. */
export function targetFor(path: string): number {
  const p = path.split('?')[0] ?? '';
  if (p === '/search' || /^\/stores\/[^/]+\/search$/.test(p)) return 2000;
  if (p.startsWith('/admin') || p.startsWith('/merchant/dashboard')) return 2000;
  return 1000;
}

/** green under the target, amber up to 1.5×, red above. */
export function toneFor(ms: number, target: number): 'good' | 'warn' | 'bad' {
  if (ms < target) return 'good';
  if (ms <= target * 1.5) return 'warn';
  return 'bad';
}

/** Server total of the newest request whose path starts with `prefix` (GET only), for the page's ms badge. */
export function lastTotal(prefix: string): number | undefined {
  const e = entries.find((x) => x.method === 'GET' && x.path.startsWith(prefix));
  return e?.total;
}
