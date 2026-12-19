// Cart (Redis) + checkout transaction (T04) on the DEMO store only. Every row written here is removed in
// afterAll (scripts/lib/demo-writes.ts), and stock and the order sequence are put back.
import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  demoCounts,
  restoreDemo,
  snapshotDemo,
  stockOf,
  type DemoSnapshot,
} from '../scripts/lib/demo-writes.js';
import { createApp } from '../src/app.js';
import { Writable } from 'node:stream';
import { closePool, getPool } from '../src/db/pool.js';
import { addLogSink } from '../src/lib/logger.js';
import { fromCents, toCents } from '../src/lib/money.js';
import { closeRedis, getRedis, readyRedis } from '../src/redis.js';
import { DEMO_SLUG, demoPassword, integrationReady } from './helpers.js';

describe('money (offline)', () => {
  it('converts without floats', () => {
    expect(toCents('18.50')).toBe(1850);
    expect(toCents('7.5')).toBe(750);
    expect(toCents('4')).toBe(400);
    expect(fromCents(toCents('0.10') + toCents('0.20'))).toBe('0.30');
    expect(fromCents(5490)).toBe('54.90');
    expect(() => toCents('1.234')).toThrow();
  });
});

async function redisReady(): Promise<boolean> {
  try {
    await (await readyRedis(3000)).ping();
    return true;
  } catch {
    console.warn(
      '[skip] cart/checkout: Redis not reachable (docker compose -f ops/docker-compose.yml up -d)',
    );
    return false;
  }
}

const ready = (await integrationReady('cart/checkout')) && (await redisReady());
const app = createApp();

describe.skipIf(!ready)('cart + checkout (demo store, cleaned up after)', () => {
  let snap: DemoSnapshot;
  let token = '';
  let customerId = 0;
  let storeId = 0;
  const sku: Record<string, number> = {};
  let foreignProduct = 0;
  const auth = () => ({ Authorization: `Bearer ${token}` });
  let n = 0;
  const key = () => `test-${Date.now()}-${++n}`;
  const body = (provider = 'card', extra: Record<string, unknown> = {}) => ({
    shipping: { city: 'Jenin', country: 'ps' },
    payment: { provider, ...extra },
  });
  const cartKey = () => `cart:${storeId}:${userId}`;
  let userId = 0;

  const add = (productId: number, qty: number) =>
    request(app).post('/api/cart/items').set(auth()).send({ productId, qty });
  const checkout = (k: string | null, b: object = body()) => {
    const r = request(app).post('/api/checkout').set(auth());
    return (k ? r.set('Idempotency-Key', k) : r).send(b);
  };
  const ordersOfCustomer = async () => {
    const [r] = await getPool().query<RowDataPacket[]>(
      'SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND customer_id = ? AND id > ?',
      [storeId, customerId, snap.maxOrderId],
    );
    return Number(r[0]?.n);
  };

  beforeAll(async () => {
    snap = await snapshotDemo();
    const login = await request(app)
      .post('/api/auth/login')
      .send({ storeSlug: DEMO_SLUG, email: 'shopper5@demo.souqly.test', password: demoPassword() })
      .expect(200);
    token = String(login.body.token);
    customerId = Number(login.body.user.customerId);
    storeId = Number(login.body.user.storeId);
    userId = Number(login.body.user.id);
    const [rows] = await getPool().query<RowDataPacket[]>('SELECT id, sku FROM products WHERE store_id = ?', [
      storeId,
    ]);
    for (const r of rows) sku[String(r.sku)] = Number(r.id);
    const [f] = await getPool().query<RowDataPacket[]>('SELECT id FROM products WHERE store_id = 1 LIMIT 1');
    foreignProduct = Number(f[0]?.id);
    await getRedis().del(cartKey());
  }, 30_000);

  beforeEach(async () => {
    await getRedis().del(cartKey());
  });

  afterAll(async () => {
    if (ready) {
      await getRedis().del(cartKey(), `${cartKey()}:sid`);
      await restoreDemo(snap);
      const left = await demoCounts(snap);
      expect(left).toEqual({ orders: 0, order_items: 0, payments: 0, events: 0, idempotency_keys: 0 });
    }
    await closeRedis();
    await closePool();
  }, 60_000);

  // ---------------- cart ----------------
  it('cart: add, add again, set, remove; totals in money strings', async () => {
    const empty = await request(app).get('/api/cart').set(auth()).expect(200);
    expect(empty.body.cart).toMatchObject({ lines: [], canCheckout: false, subtotal: '0.00' });
    const p = sku['DEMO-0001'] as number;
    await add(p, 2).expect(201);
    const two = await add(p, 1).expect(201);
    expect(two.body.cart.lines[0]).toMatchObject({
      productId: p,
      qty: 3,
      price: '18.50',
      lineTotal: '55.50',
    });
    const set = await request(app).patch(`/api/cart/items/${p}`).set(auth()).send({ qty: 1 }).expect(200);
    expect(set.body.cart).toMatchObject({ itemCount: 1, subtotal: '18.50', canCheckout: true });
    const del = await request(app).delete(`/api/cart/items/${p}`).set(auth()).expect(200);
    expect(del.body.cart.lines).toEqual([]);
  });

  it('cart: each change writes one add/remove event in the demo store', async () => {
    const before = (await demoCounts(snap)).events;
    await add(sku['DEMO-0002'] as number, 1).expect(201);
    await request(app).delete(`/api/cart/items/${sku['DEMO-0002']}`).set(auth()).expect(200);
    const [rows] = await getPool().query<RowDataPacket[]>(
      'SELECT event_type FROM events WHERE id > ? AND store_id = ? AND customer_id = ? ORDER BY id DESC LIMIT 2',
      [snap.maxEventId, storeId, customerId],
    );
    expect(rows.map((r) => r.event_type)).toEqual(['remove_from_cart', 'add_to_cart']);
    expect((await demoCounts(snap)).events).toBe(Number(before) + 2);
  });

  it('cart: inactive → 409, other store → 404, over 99 → 409/400, no token → 401', async () => {
    const inactive = await add(sku['DEMO-0011'] as number, 1).expect(409);
    expect(inactive.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    await add(foreignProduct, 1).expect(404);
    await add(sku['DEMO-0001'] as number, 100).expect(400);
    await add(sku['DEMO-0001'] as number, 99).expect(201);
    const over = await add(sku['DEMO-0001'] as number, 1).expect(409);
    expect(over.body.error.code).toBe('QTY_LIMIT');
    await request(app).get('/api/cart').expect(401);
  });

  // ---------------- checkout ----------------
  it('happy path: one order from locked prices, stock down, cart cleared, timing header', async () => {
    const p1 = sku['DEMO-0001'] as number;
    const p2 = sku['DEMO-0002'] as number;
    const [s1, s2] = [await stockOf(p1), await stockOf(p2)];
    await add(p1, 2).expect(201);
    await add(p2, 1).expect(201);
    const r = await checkout(key()).expect(201);
    expect(r.headers['idempotent-replayed']).toBe('false');
    expect(r.headers['server-timing']).toMatch(/^db;dur=/);
    expect(r.body.order).toMatchObject({
      store_id: storeId,
      status: 'paid',
      subtotal: '49.90', // 2 × 18.50 + 12.90
      shipping_fee: '5.00', // under the 50.00 free-shipping threshold
      discount: '0.00',
      total: '54.90',
      item_count: 3,
    });
    expect(r.body.order.order_number).toMatch(/^S201-\d{8}$/);
    expect(r.body.items).toHaveLength(2);
    expect(r.body.payments[0]).toMatchObject({ provider: 'card', status: 'captured', amount: '54.90' });
    expect(await stockOf(p1)).toBe(s1 - 2);
    expect(await stockOf(p2)).toBe(s2 - 1);
    const cart = await request(app).get('/api/cart').set(auth()).expect(200);
    expect(cart.body.cart.lines).toEqual([]);
    // The shopper sees it in the order history, with items and payment.
    const detail = await request(app)
      .get(`/api/me/orders/${r.body.order.order_number}`)
      .set(auth())
      .expect(200);
    expect(detail.body.items).toHaveLength(2);
    expect(detail.body.payments[0].status).toBe('captured');
  });

  it('idempotent replay: same key → same order, nothing written twice; other body → 422', async () => {
    const p = sku['DEMO-0003'] as number;
    await add(p, 1).expect(201);
    const k = key();
    const first = await checkout(k).expect(201);
    const stock = await stockOf(p);
    const orders = await ordersOfCustomer();
    await add(p, 1).expect(201); // even with a new cart, the key names the first checkout
    const again = await checkout(k).expect(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.order.id).toBe(first.body.order.id);
    expect(again.body.order.order_number).toBe(first.body.order.order_number);
    expect(await stockOf(p)).toBe(stock);
    expect(await ordersOfCustomer()).toBe(orders);
    const other = await checkout(k, body('paypal')).expect(422);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('double click: two concurrent requests with one key → one order (201 + 200 replay)', async () => {
    const p = sku['DEMO-0004'] as number;
    await add(p, 1).expect(201);
    const stock = await stockOf(p);
    const k = key();
    const [a, b] = await Promise.all([checkout(k), checkout(k)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.order.id).toBe(b.body.order.id);
    expect(await stockOf(p)).toBe(stock - 1);
  });

  it('out of stock: 409 with the line, nothing written, cart kept', async () => {
    const p = sku['DEMO-0010'] as number; // stock 5
    const stock = await stockOf(p);
    await add(p, stock + 1).expect(201); // the cart does not check stock; checkout does, under lock
    const before = await demoCounts(snap);
    const r = await checkout(key()).expect(409);
    expect(r.body.error).toMatchObject({
      code: 'OUT_OF_STOCK',
      details: { productId: p, requested: stock + 1, available: stock },
    });
    expect(await demoCounts(snap)).toEqual(before);
    expect(await stockOf(p)).toBe(stock);
    const cart = await request(app).get('/api/cart').set(auth()).expect(200);
    expect(cart.body.cart.lines[0]).toMatchObject({ productId: p, problem: 'insufficient_stock' });
    const zero = sku['DEMO-0012'] as number; // stock 0
    await getRedis().del(cartKey());
    await add(zero, 1).expect(201);
    expect((await checkout(key()).expect(409)).body.error.code).toBe('OUT_OF_STOCK');
  });

  it('inactive or foreign product reaching the cart → 409 at checkout (checked under lock)', async () => {
    for (const p of [sku['DEMO-0011'] as number, foreignProduct]) {
      await getRedis().del(cartKey());
      await getRedis().hset(cartKey(), String(p), '1'); // e.g. deactivated after it was added
      const r = await checkout(key()).expect(409);
      expect(r.body.error).toMatchObject({ code: 'PRODUCT_UNAVAILABLE', details: { productId: p } });
    }
  });

  it('payment declined: 402, rolled back (no order, stock and events unchanged), key not burnt', async () => {
    const p = sku['DEMO-0005'] as number;
    await add(p, 2).expect(201);
    const stock = await stockOf(p);
    const before = await demoCounts(snap);
    const k = key();
    const r = await checkout(k, body('card', { simulate: 'decline' })).expect(402);
    expect(r.body.error.code).toBe('PAYMENT_FAILED');
    expect(await demoCounts(snap)).toEqual(before);
    expect(await stockOf(p)).toBe(stock);
    // A failed attempt stores no key: the client may retry with the same key and a working payment.
    const ok = await checkout(k, body('card')).expect(201);
    expect(ok.body.order.total).toBe('35.00'); // 2 × 15.00 + 5.00 shipping
  });

  it('cash on delivery: order pending, payment authorized; free shipping from 50.00', async () => {
    await add(sku['DEMO-0006'] as number, 1).expect(201); // 79.00
    const r = await checkout(key(), body('cod')).expect(201);
    expect(r.body.order).toMatchObject({ status: 'pending', shipping_fee: '0.00', total: '79.00' });
    expect(r.body.payments[0]).toMatchObject({ provider: 'cod', status: 'authorized' });
  });

  it('validation: no key → 400, empty cart → 400 CART_EMPTY, decline only for online payments', async () => {
    await checkout(null).expect(400);
    expect((await checkout(key()).expect(400)).body.error.code).toBe('CART_EMPTY');
    await add(sku['DEMO-0007'] as number, 1).expect(201);
    await checkout(key(), body('cod', { simulate: 'decline' })).expect(400);
  });

  it('isolation is internal: "isolation" in the HTTP body is stripped, the transaction runs READ COMMITTED', async () => {
    const committed: { orderNumber?: string; isolation?: string }[] = [];
    addLogSink(
      new Writable({
        write(chunk: Buffer, _e, cb) {
          for (const raw of chunk.toString('utf8').split('\n')) {
            if (!raw.trim()) continue;
            const l = JSON.parse(raw) as { event?: string; orderNumber?: string; isolation?: string };
            if (l.event === 'checkout_committed') committed.push(l);
          }
          cb();
        },
      }),
      'info',
    );
    await add(sku['DEMO-0009'] as number, 1).expect(201);
    const r = await checkout(key(), { ...body(), isolation: 'SERIALIZABLE' }).expect(201);
    const line = committed.find((l) => l.orderNumber === r.body.order.order_number);
    expect(line?.isolation).toBe('READ COMMITTED');
  });
});
