import { api, ApiError, buildUrl } from './api';
import { parseServerTiming, parseResponseTime, timings } from './timing';
import { authStore } from '@/stores/auth';
import { safeNext } from '@/routes/next';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

afterEach(() => {
  vi.unstubAllGlobals();
  authStore.expire('logout');
  timings.clear();
});

describe('Server-Timing parsing', () => {
  it('reads db/app/total and the description', () => {
    expect(parseServerTiming('db;dur=205.1;desc="2 queries", app;dur=7.3, total;dur=212.4')).toEqual({
      db: 205.1, dbDesc: '2 queries', app: 7.3, total: 212.4,
    });
  });
  it('ignores junk and missing headers', () => {
    expect(parseServerTiming(null)).toEqual({});
    expect(parseServerTiming('cache;desc=hit, db;dur=abc')).toEqual({});
    expect(parseResponseTime('212.4ms')).toBe(212.4);
  });
});

describe('api()', () => {
  it('builds the URL without empty query values', () => {
    expect(buildUrl('/stores/x/products', { sort: 'price_asc', cursor: undefined, category: '' })).toBe('/api/stores/x/products?sort=price_asc');
  });

  it('parses the error shape into ApiError and records timing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      json(409, { error: { code: 'OUT_OF_STOCK', message: 'no', requestId: 'r-1', details: { productId: 5 } } }, {
        'Server-Timing': 'db;dur=12.5, app;dur=1.5, total;dur=14', 'X-Request-Id': 'r-1',
      })));
    const err = await api('/checkout', { method: 'POST', body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'OUT_OF_STOCK', requestId: 'r-1', details: { productId: 5 } });
    expect(timings.get()[0]).toMatchObject({ method: 'POST', path: '/checkout', status: 409, db: 12.5, app: 1.5, total: 14, requestId: 'r-1' });
  });

  it('maps a non-JSON 5xx to INTERNAL and reads Retry-After', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>bad gateway</html>', { status: 502, headers: { 'Retry-After': '5' } })));
    const err = (await api('/x').catch((e) => e)) as ApiError;
    expect(err.code).toBe('INTERNAL');
    expect(err.retryAfter).toBe(5);
  });

  it('a network failure becomes NETWORK_ERROR (status 0, transient)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const err = (await api('/x').catch((e) => e)) as ApiError;
    expect(err).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect(err.transient).toBe(true);
  });

  it('sends the bearer token and drops it on 401 TOKEN_EXPIRED', async () => {
    authStore.set({ token: 'a.b.c', expiresAt: new Date(Date.now() + 3600e3).toISOString(), user: { id: 1, role: 'customer', email: 'a@b.c', storeId: 201, customerId: 9 } });
    const seen: string[] = [];
    const reasons: string[] = [];
    const off = authStore.onExpire((r) => reasons.push(r));
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      seen.push((init.headers as Record<string, string>).Authorization ?? '');
      return json(401, { error: { code: 'TOKEN_EXPIRED', message: 'expired' } });
    }));
    await api('/cart').catch(() => undefined);
    off();
    expect(seen).toEqual(['Bearer a.b.c']);
    expect(authStore.get()).toBeNull();
    expect(reasons).toEqual(['expired']);
  });
});

describe('safeNext', () => {
  it('allows same-site paths only', () => {
    expect(safeNext('/account/orders?x=1')).toBe('/account/orders?x=1');
    expect(safeNext('//evil.com')).toBe('/');
    expect(safeNext('https://evil.com')).toBe('/');
    expect(safeNext('/\\evil.com')).toBe('/');
    expect(safeNext('/login?next=/x')).toBe('/');
  });
});

describe('auth store bootstrap', () => {
  it('restores a live session from sessionStorage at module load', async () => {
    vi.resetModules();
    sessionStorage.setItem('souqly.session', JSON.stringify({ token: 'a.b.c', expiresAt: new Date(Date.now() + 60e3).toISOString(), user: { id: 1, role: 'merchant', email: 'm@x', storeId: 201, customerId: null } }));
    const { authStore: fresh } = await import('@/stores/auth');
    expect(fresh.get()?.user.role).toBe('merchant');
    sessionStorage.clear();
  });
  it('drops an expired one', async () => {
    vi.resetModules();
    sessionStorage.setItem('souqly.session', JSON.stringify({ token: 'a.b.c', expiresAt: new Date(Date.now() - 1).toISOString(), user: { id: 1, role: 'merchant', email: 'm@x', storeId: 201, customerId: null } }));
    const { authStore: fresh } = await import('@/stores/auth');
    expect(fresh.get()).toBeNull();
    expect(sessionStorage.getItem('souqly.session')).toBeNull();
  });
});
