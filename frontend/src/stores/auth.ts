// Auth store (framework-free, so api.ts can read it). The token lives in memory and is mirrored to
// sessionStorage so it survives a reload (docs/api.md §Authentication) — never localStorage, never a URL.
// Claims are decoded for display only: the server trusts nothing it did not sign.
export type Role = 'customer' | 'merchant' | 'admin';
export interface SessionUser {
  id: number;
  role: Role;
  email: string;
  storeId: number | null;
  customerId: number | null;
}
export interface Session {
  token: string;
  expiresAt: string;
  user: SessionUser;
}
export type ExpireReason = 'expired' | 'invalid' | 'logout';

const KEY = 'souqly.session';
let session: Session | null = load();
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const expireListeners = new Set<(r: ExpireReason) => void>();

// A function declaration (hoisted): load() runs while this module is still being evaluated.
function isLive(s: Session) {
  return !!s.token && new Date(s.expiresAt).getTime() > Date.now();
}

function load(): Session | null {
  try {
    const raw = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return isLive(s) ? s : (sessionStorage.removeItem(KEY), null);
  } catch {
    return null;
  }
}
const emit = () => listeners.forEach((l) => l());

function arm() {
  clearTimeout(timer);
  if (!session) return;
  const ms = new Date(session.expiresAt).getTime() - Date.now();
  // setTimeout caps at ~24.8 days; tokens last 2 h.
  timer = setTimeout(() => authStore.expire('expired'), Math.max(0, Math.min(ms, 2 ** 31 - 1)));
}

/** Base64url JSON payload of a JWT, for display only (no verification). */
export function decodeClaims(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    return JSON.parse(decodeURIComponent(escape(json))) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export const authStore = {
  get: () => session,
  token: () => (session && isLive(session) ? session.token : null),
  set(s: Session) {
    session = s;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* private mode: memory only */
    }
    arm();
    emit();
  },
  /** Drop the session. 'expired'/'invalid' also notify the UI (toast + redirect to login with next). */
  expire(reason: ExpireReason) {
    if (!session) return;
    session = null;
    clearTimeout(timer);
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    emit();
    expireListeners.forEach((l) => l(reason));
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  onExpire(l: (r: ExpireReason) => void) {
    expireListeners.add(l);
    return () => void expireListeners.delete(l);
  },
};
arm();
