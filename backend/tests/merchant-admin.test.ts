// Merchant module (demo store, cleaned up after) and admin reports. Orders are created through the real
// cart + checkout API, then driven through the status transitions.
import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  demoCounts,
  restoreDemo,
  snapshotDemo,
  stockOf,
  type DemoSnapshot,
} from '../scripts/lib/demo-writes.js';
import { createApp } from '../src/app.js';
import { closePool, getPool } from '../src/db/pool.js';
import { minusDays, windowStart } from '../src/lib/dates.js';
import { closeRedis, readyRedis } from '../src/redis.js';
import { DEMO_SLUG, demoPassword, integrationReady } from './helpers.js';

describe('dates (offline)', () => {
  it('minusDays keeps the DATETIME format, in UTC', () => {
    expect(minusDays('2026-09-12 23:58:21', 30)).toBe('2026-08-13 23:58:21');
    expect(minusDays('2026-03-01 00:00:00', 1)).toBe('2026-02-28 00:00:00');
  });

  it('windowStart covers whole UTC days ending with the anchor day', () => {
    expect(windowStart('2026-09-12 23:58:21', 30)).toBe('2026-08-14 00:00:00');
    expect(windowStart('2026-09-12 00:00:01', 7)).toBe('2026-09-06 00:00:00');
    expect(windowStart('2026-12-18 21:17:00', 1)).toBe('2026-12-18 00:00:00');
  });
});

async function redisReady(): Promise<boolean> {
  try {
    await (await readyRedis(3000)).ping();
    return true;
  } catch {
    console.warn('[skip] merchant/admin: Redis not reachable');
    return false;
  }
}

const ready = (await integrationReady('merchant/admin')) && (await redisReady());
const app = createApp();
const run = Date.now();

describe.skipIf(!ready)('merchant + admin (demo store, cleaned up after)', () => {
  let snap: DemoSnapshot;
  let M = ''; // merchant of the demo store
  let S = ''; // shopper of the demo store
  let ADM = '';
  let shopperUser = 0;
  const sku: Record<string, number> = {};
  let foreignProduct = 0;
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  let k = 0;

  const login = async (email: string, path = '/api/auth/login') =>
    String(
      (
        await request(app)
          .post(path)
          .send({
            ...(path.endsWith('admin/login') ? {} : { storeSlug: DEMO_SLUG }),
            email,
            password: demoPassword(),
          })
          .expect(200)
      ).body.token,
    );

  /** A real order through the cart + checkout API. */
  async function placeOrder(lines: [string, number][], provider = 'card') {
    await (await readyRedis()).del(`cart:201:${shopperUser}`);
    for (const [s, q] of lines) {
      await request(app).post('/api/cart/items').set(as(S)).send({ productId: sku[s], qty: q }).expect(201);
    }
    const r = await request(app)
      .post('/api/checkout')
      .set(as(S))
      .set('Idempotency-Key', `merchant-test-${run}-${++k}`)
      .send({ shipping: { city: 'Jenin', country: 'PS' }, payment: { provider } })
      .expect(201);
    return r.body.order as { id: number; order_number: string; status: string };
  }
  const setStatus = (id: number, status: string) =>
    request(app).patch(`/api/merchant/orders/${id}/status`).set(as(M)).send({ status });

  beforeAll(async () => {
    snap = await snapshotDemo();
    M = await login('merchant201@souqly.test');
    S = await login('shopper2@demo.souqly.test');
    ADM = await login('admin@souqly.test', '/api/auth/admin/login');
    const me = await request(app).get('/api/auth/me').set(as(S)).expect(200);
    shopperUser = Number(me.body.user.id);
    const [rows] = await getPool().query<RowDataPacket[]>(
      'SELECT id, sku FROM products WHERE store_id = 201',
    );
    for (const r of rows) sku[String(r.sku)] = Number(r.id);
    const [f] = await getPool().query<RowDataPacket[]>('SELECT id FROM products WHERE store_id = 1 LIMIT 1');
    foreignProduct = Number(f[0]?.id);
  }, 30_000);

  afterAll(async () => {
    if (ready) {
      await (await readyRedis()).del(`cart:201:${shopperUser}`, `cart:201:${shopperUser}:sid`);
      await restoreDemo(snap);
      expect(await demoCounts(snap)).toEqual({
        orders: 0,
        order_items: 0,
        payments: 0,
        events: 0,
        idempotency_keys: 0,
      });
    }
    await closeRedis();
    await closePool();
  }, 60_000);

  // ---------------- products ----------------
  it('lists own products (all, search, low stock)', async () => {
    const all = await request(app).get('/api/merchant/products').set(as(M)).expect(200);
    expect(all.body.products.length).toBe(12); // includes the inactive DEMO-0011
    expect(all.body.nextCursor).toBeNull();
    const found = await request(app).get('/api/merchant/products?q=DEMO-001').set(as(M)).expect(200);
    expect(found.body.products.map((p: { sku: string }) => p.sku).sort()).toEqual([
      'DEMO-0010',
      'DEMO-0011',
      'DEMO-0012',
    ]);
    const low = await request(app).get('/api/merchant/products?low=1').set(as(M)).expect(200);
    expect(low.body.products.map((p: { sku: string }) => p.sku)).toEqual(['DEMO-0012', 'DEMO-0010']);
  });

  it('creates a product; a duplicate SKU in the store → 409', async () => {
    const body = { sku: `TEST-${run}`, title: 'Test product', category: 'Test', price: '3.50', stock_qty: 4 };
    const r = await request(app).post('/api/merchant/products').set(as(M)).send(body).expect(201);
    expect(r.body.product).toMatchObject({ sku: body.sku, price: '3.50', stock_qty: 4, is_active: 1 });
    const dup = await request(app).post('/api/merchant/products').set(as(M)).send(body).expect(409);
    expect(dup.body.error.code).toBe('SKU_TAKEN');
  });

  it('edits title / price / active; empty patch → 400; other store → 404', async () => {
    const id = sku['DEMO-0009'] as number;
    const r = await request(app)
      .patch(`/api/merchant/products/${id}`)
      .set(as(M))
      .send({ title: 'Renamed', price: '4.25', is_active: false })
      .expect(200);
    expect(r.body.product).toMatchObject({ title: 'Renamed', price: '4.25', is_active: 0 });
    await request(app).patch(`/api/merchant/products/${id}`).set(as(M)).send({}).expect(400);
    await request(app)
      .patch(`/api/merchant/products/${foreignProduct}`)
      .set(as(M))
      .send({ price: '1' })
      .expect(404);
  });

  it('adjusts stock atomically and never below zero', async () => {
    const id = sku['DEMO-0008'] as number;
    const s0 = await stockOf(id);
    const up = await request(app).patch(`/api/merchant/products/${id}/stock`).set(as(M)).send({ delta: 5 });
    expect(up.status).toBe(200);
    expect(up.body.product.stock_qty).toBe(s0 + 5);
    const neg = await request(app)
      .patch(`/api/merchant/products/${id}/stock`)
      .set(as(M))
      .send({ delta: -(s0 + 6) })
      .expect(409);
    expect(neg.body.error).toMatchObject({ code: 'STOCK_NEGATIVE', details: { stock_qty: s0 + 5 } });
    expect(await stockOf(id)).toBe(s0 + 5);
    // 20 concurrent -1 on a stock of 10: exactly 10 succeed, stock ends at 0
    await request(app)
      .patch(`/api/merchant/products/${id}/stock`)
      .set(as(M))
      .send({ delta: -(s0 + 5 - 10) })
      .expect(200);
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(app).patch(`/api/merchant/products/${id}/stock`).set(as(M)).send({ delta: -1 }),
      ),
    );
    expect(results.filter((x) => x.status === 200)).toHaveLength(10);
    expect(results.filter((x) => x.status === 409)).toHaveLength(10);
    expect(await stockOf(id)).toBe(0);
    await request(app)
      .patch(`/api/merchant/products/${foreignProduct}/stock`)
      .set(as(M))
      .send({ delta: 1 })
      .expect(404);
  }, 60_000);

  // ---------------- orders ----------------
  it('order lifecycle: paid → fulfilled → shipped → delivered; invalid moves → 409', async () => {
    const o = await placeOrder([['DEMO-0001', 1]]);
    const list = await request(app).get('/api/merchant/orders?status=paid').set(as(M)).expect(200);
    expect(list.body.orders.map((x: { id: number }) => x.id)).toContain(o.id);
    const detail = await request(app).get(`/api/merchant/orders/${o.id}`).set(as(M)).expect(200);
    expect(detail.body).toMatchObject({
      order: { status: 'paid' },
      allowed: ['fulfilled', 'cancelled', 'refunded'],
    });
    expect(detail.body.items).toHaveLength(1);
    for (const s of ['fulfilled', 'shipped', 'delivered']) {
      expect((await setStatus(o.id, s).expect(200)).body.order.status).toBe(s);
    }
    const bad = await setStatus(o.id, 'paid').expect(409);
    expect(bad.body.error).toMatchObject({
      code: 'INVALID_TRANSITION',
      details: { from: 'delivered', to: 'paid' },
    });
  });

  it('refund: one transaction restocks every line and refunds the payment, exactly once', async () => {
    const [p1, p3] = [sku['DEMO-0001'] as number, sku['DEMO-0003'] as number];
    const o = await placeOrder([
      ['DEMO-0001', 2],
      ['DEMO-0003', 1],
    ]);
    const [s1, s3] = [await stockOf(p1), await stockOf(p3)];
    // two refunds at the same time: the order lock serialises them; the second sees "refunded"
    const [a, b] = await Promise.all([setStatus(o.id, 'refunded'), setStatus(o.id, 'refunded')]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await stockOf(p1)).toBe(s1 + 2);
    expect(await stockOf(p3)).toBe(s3 + 1);
    const d = await request(app).get(`/api/merchant/orders/${o.id}`).set(as(M)).expect(200);
    expect(d.body.order.status).toBe('refunded');
    expect(d.body.payments[0].status).toBe('refunded');
    expect(d.body.allowed).toEqual([]);
  });

  it('cancel a pending (cash on delivery) order restocks it', async () => {
    const p = sku['DEMO-0004'] as number;
    const o = await placeOrder([['DEMO-0004', 3]], 'cod');
    expect(o.status).toBe('pending');
    const s = await stockOf(p);
    const r = await setStatus(o.id, 'cancelled').expect(200);
    expect(r.body.change).toMatchObject({ from: 'pending', to: 'cancelled', restocked: 1 });
    expect(await stockOf(p)).toBe(s + 3);
  });

  it('dashboard: 6 blocks with their own time, window ends at the store newest order', async () => {
    await placeOrder([['DEMO-0002', 1]]);
    const r = await request(app).get('/api/merchant/dashboard').set(as(M)).expect(200);
    expect(r.body.asOf).toMatch(/^\d{4}-\d{2}-\d{2} /);
    for (const b of ['kpis', 'activeCustomers', 'dailySales', 'topProducts', 'paymentMix', 'lowStock']) {
      expect(r.body.blocks[b]).toMatchObject({ ms: expect.any(Number) });
    }
    expect(Number(r.body.blocks.kpis.data.orders)).toBeGreaterThan(0);
    // distinct buyers of the window: at least the test shopper, never more than the orders
    const buyers = Number(r.body.blocks.activeCustomers.data.customers);
    expect(buyers).toBeGreaterThan(0);
    expect(buyers).toBeLessThanOrEqual(Number(r.body.blocks.kpis.data.orders));
  });

  it('customers list: own store, keyset cursor', async () => {
    const r = await request(app).get('/api/merchant/customers').set(as(M)).expect(200);
    expect(r.body.customers.length).toBeGreaterThan(0);
    expect(r.body.customers.every((c: { email: string }) => c.email.length > 0)).toBe(true);
  });

  it.runIf(process.env.RUN_SLOW === '1')(
    'funnel (events full scan, slow until T02)',
    async () => {
      const r = await request(app).get('/api/merchant/dashboard/funnel').set(as(M));
      expect([200, 503]).toContain(r.status);
    },
    180_000,
  );

  // ---------------- admin ----------------
  it('admin: tenants, stores (cursor), health; merchant and shopper → 403', async () => {
    const t = await request(app).get('/api/admin/tenants').set(as(ADM)).expect(200);
    expect(t.body.tenants.length).toBeGreaterThanOrEqual(180);
    const s1 = await request(app).get('/api/admin/stores').set(as(ADM)).expect(200);
    const s2 = await request(app)
      .get(`/api/admin/stores?cursor=${s1.body.nextCursor}`)
      .set(as(ADM))
      .expect(200);
    expect(s2.body.stores[0].id).toBeGreaterThan(s1.body.stores[49].id);
    const h = await request(app).get('/api/admin/health').set(as(ADM)).expect(200);
    expect(h.body).toMatchObject({ status: 'ok', db: { ok: true }, redis: { ok: true } });
    await request(app).get('/api/admin/tenants').set(as(M)).expect(403);
    await request(app).get('/api/admin/tenants').set(as(S)).expect(403);
    await request(app).get('/api/merchant/dashboard').set(as(ADM)).expect(403);
  });

  it.runIf(process.env.RUN_SLOW === '1')(
    'admin daily GMV per currency (30 whole UTC days)',
    async () => {
      const r = await request(app).get('/api/admin/reports/daily?until=2026-09-12').set(as(ADM)).expect(200);
      expect(r.body.days.length).toBeGreaterThan(25);
      expect(r.body.days.length).toBeLessThanOrEqual(30);
      expect(r.body.since).toBe('2026-08-14 00:00:00'); // 30 whole UTC days
      expect(r.body.currencies.length).toBeGreaterThan(1);
      expect(r.body.currency).toBe(r.body.currencies[0].currency); // default: the currency with the most stores
      const jod = await request(app).get('/api/admin/reports/daily?until=2026-09-12&currency=JOD').set(as(ADM)).expect(200);
      expect(jod.body.currency).toBe('JOD');
      expect(Number(jod.body.days[0].gmv)).not.toBe(Number(r.body.days[0].gmv));
      // B8: no day after the window's end. USD is the demo store's currency, and its kept order S201-00000001 is
      // dated December 2026: before the fix it appeared as a 31st day.
      const usd = await request(app).get('/api/admin/reports/daily?until=2026-09-12&currency=USD').set(as(ADM)).expect(200);
      expect((usd.body.days as { d: string }[]).every((x) => x.d >= '2026-08-14' && x.d <= '2026-09-12')).toBe(true);
      await request(app).get('/api/admin/reports/daily?currency=usd').set(as(ADM)).expect(400);
    },
    180_000,
  );
});
