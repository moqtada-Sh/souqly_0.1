// Checkout button lock and same-key retry, with a mocked fetch (nothing reaches a server).
import { placeOrder } from '@/api/checkout';
import { createLock, MAX_RETRIES, sendWithRetry } from './checkoutFlow';

const body = { shipping: { city: 'Jenin', country: 'PS' }, payment: { provider: 'card' as const } };
const ok = (replayed = false) =>
  new Response(JSON.stringify({ order: { order_number: 'S201-00000001' }, items: [], payments: [] }), {
    status: replayed ? 200 : 201,
    headers: { 'Content-Type': 'application/json', ...(replayed ? { 'Idempotent-Replayed': 'true' } : {}) },
  });
const fail = (status: number, code: string) =>
  new Response(JSON.stringify({ error: { code, message: code, requestId: 'r1' } }), { status, headers: { 'Content-Type': 'application/json' } });
const noWait = () => Promise.resolve();

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const keysSent = () => fetchMock.mock.calls.map((c) => (c[1] as RequestInit & { headers: Record<string, string> }).headers['Idempotency-Key']);

describe('checkout: same key on retry', () => {
  it('503 TX_CONFLICT then 201: two requests, one key', async () => {
    fetchMock.mockResolvedValueOnce(fail(503, 'TX_CONFLICT')).mockResolvedValueOnce(ok());
    const r = await sendWithRetry('key-123456', (k) => placeOrder(k, body), undefined, noWait);
    expect(r.order.order_number).toBe('S201-00000001');
    expect(keysSent()).toEqual(['key-123456', 'key-123456']);
  });

  it('a replayed answer is reported as such', async () => {
    fetchMock.mockResolvedValueOnce(ok(true));
    const r = await placeOrder('key-123456', body);
    expect(r.replayed).toBe(true);
  });

  it(`stops after ${MAX_RETRIES} retries`, async () => {
    fetchMock.mockImplementation(async () => fail(503, 'QUERY_TIMEOUT'));
    await expect(sendWithRetry('key-abcdefgh', (k) => placeOrder(k, body), undefined, noWait)).rejects.toMatchObject({ code: 'QUERY_TIMEOUT' });
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_RETRIES);
    expect(new Set(keysSent())).toEqual(new Set(['key-abcdefgh']));
  });

  it('402 PAYMENT_FAILED is not retried', async () => {
    fetchMock.mockResolvedValueOnce(fail(402, 'PAYMENT_FAILED'));
    await expect(sendWithRetry('key-zzzzzzzz', (k) => placeOrder(k, body), undefined, noWait)).rejects.toMatchObject({ status: 402 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('409 OUT_OF_STOCK is not retried', async () => {
    fetchMock.mockResolvedValueOnce(fail(409, 'OUT_OF_STOCK'));
    await expect(sendWithRetry('key-yyyyyyyy', (k) => placeOrder(k, body), undefined, noWait)).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('checkout: the button lock', () => {
  it('a double click sends one request', async () => {
    let release!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
    const lock = createLock();
    const first = lock.run(() => placeOrder('key-dbl-click', body));
    const second = await lock.run(() => placeOrder('key-dbl-click', body));
    expect(second).toBeNull();
    expect(lock.busy).toBe(true);
    release(ok());
    await first;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lock.busy).toBe(false);
  });
});
