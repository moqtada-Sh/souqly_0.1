// Command palette open state (tiny, framework-free) + recent searches. The palette UI itself is a lazy chunk.
const listeners = new Set<() => void>();
let open = false;
let initial = '';
export const palette = {
  isOpen: () => open,
  initialQuery: () => initial,
  open(q = '') {
    initial = q;
    open = true;
    listeners.forEach((l) => l());
  },
  close() {
    open = false;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

const RECENT = 'souqly.recent';
export function recentSearches(): string[] {
  try {
    return (JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[]).slice(0, 6);
  } catch {
    return [];
  }
}
export function rememberSearch(q: string) {
  const v = q.trim();
  if (v.length < 2) return;
  try {
    localStorage.setItem(RECENT, JSON.stringify([v, ...recentSearches().filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 6)));
  } catch {
    /* ignore */
  }
}
