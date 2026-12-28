// X1 findings of the local rehearsal (evidence/x1/rehearsal_2026-12-28.md):
//  1. a store-move 503 carries Retry-After (DB-free);
//  2. a cart change whose event row is refused during a move still answers 201 and changes the cart exactly once
//     (integration: demo store, Redis cart only; the event write is replaced by a refusal, so no row is written).
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as CartRepo from '../src/modules/cart/cart.repo.js';
import { AppError } from '../src/lib/errors.js';
import { errorHandler } from '../src/middleware/errors.js';

const refuse = vi.hoisted(() => ({ code: '' }));
vi.mock('../src/modules/cart/cart.repo.js', async (orig) => {
  const real = await orig<typeof CartRepo>();
  const errors = await import('../src/lib/errors.js');
  return {
    ...real,
    insertCartEvent: async (...a: Parameters<typeof real.insertCartEvent>) => {
      if (refuse.code)
        throw new errors.AppError(503, refuse.code, 'Store is being moved; retry in a few seconds');
      return real.insertCartEvent(...a);
    },
  };
});

describe('Retry-After on store-move 503s (offline)', () => {
  const app = express();
  const quiet = { warn: () => undefined, error: () => undefined, info: () => undefined };
  app.use((req, _res, next) => {
    // the error handler logs every 5xx through req.log (pino-http in the real app)
    (req as unknown as { log: typeof quiet; id: string }).log = quiet;
    next();
  });
  app.get('/:code/:status', (req) => {
    throw new AppError(Number(req.params.status), String(req.params.code), 'x');
  });
  app.use(errorHandler);

  it.each([
    ['STORE_MIGRATING', 503, '1'],
    ['STORE_MOVED', 503, '1'],
    ['SHARD_UNAVAILABLE', 503, '5'],
  ])('%s → %s with Retry-After %s', async (code, status, after) => {
    const r = await request(app).get(`/${code}/${status}`);
    expect(r.status).toBe(status);
    expect(r.headers['retry-after']).toBe(after);
    expect(r.body.error.code).toBe(code);
  });

  it('other AppErrors keep their shape, without Retry-After', async () => {
    for (const [code, status] of [
      ['QTY_LIMIT', 409],
      ['SHARD_NOT_CONFIGURED', 503],
      ['NOT_FOUND', 404],
    ] as const) {
      const r = await request(app).get(`/${code}/${status}`);
      expect(r.status).toBe(status);
      expect(r.headers['retry-after']).toBeUndefined();
    }
  });
});

const { integrationReady, DEMO_SLUG, demoPassword } = await import('./helpers.js');
const { createApp } = await import('../src/app.js');
const { closePool, getPool } = await import('../src/db/pool.js');
const { closeRedis, getRedis, readyRedis } = await import('../src/redis.js');
const redisOk = await readyRedis()
  .then(() => true)
  .catch(() => false);
const ready = (await integrationReady('x1 cart event')) && redisOk;

describe.skipIf(!ready)('cart change during a store move (demo store, Redis cart only)', () => {
  const app = createApp();
  let token = '';
  let cartKey = '';
  let productId = 0;
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const lineQty = async () => {
    const r = await request(app).get('/api/cart').set(auth()).expect(200);
    return (
      (r.body.cart.lines as { productId: number; qty: number }[]).find((l) => l.productId === productId)
        ?.qty ?? 0
    );
  };

  beforeAll(async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ storeSlug: DEMO_SLUG, email: 'shopper4@demo.souqly.test', password: demoPassword() })
      .expect(200);
    token = String(login.body.token);
    cartKey = `cart:${login.body.user.storeId}:${login.body.user.id}`;
    const [rows] = await getPool().query("SELECT id FROM products WHERE store_id = ? AND sku = 'DEMO-0001'", [
      login.body.user.storeId,
    ]);
    productId = Number((rows as { id: number }[])[0]?.id);
    await getRedis().del(cartKey);
  }, 30_000);

  afterAll(async () => {
    refuse.code = '';
    if (ready) await getRedis().del(cartKey, `${cartKey}:sid`);
    await closeRedis();
    await closePool();
  });

  it.each(['STORE_MIGRATING', 'STORE_MOVED'])(
    'event refused with %s: 201, the cart changes exactly once',
    async (code) => {
      const before = await lineQty();
      refuse.code = code;
      const r = await request(app).post('/api/cart/items').set(auth()).send({ productId, qty: 1 });
      refuse.code = '';
      expect(r.status).toBe(201);
      expect(await lineQty()).toBe(before + 1);
    },
  );

  it('any other failure of the event write still fails the request', async () => {
    refuse.code = 'SHARD_UNAVAILABLE';
    const r = await request(app).post('/api/cart/items').set(auth()).send({ productId, qty: 1 });
    refuse.code = '';
    expect(r.status).toBe(503);
  });
});
