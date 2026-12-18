// POST /api/events/product-view against the real server, demo store only; every inserted row is removed after.
import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { demoCounts, restoreDemo, snapshotDemo, type DemoSnapshot } from '../scripts/lib/demo-writes.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { closePool, getPool } from '../src/db/pool.js';
import { closeRedis } from '../src/redis.js';
import { DEMO_SLUG, demoPassword, integrationReady } from './helpers.js';

const ready = await integrationReady('events');
const app = createApp();

describe.skipIf(!ready)('product_view event (demo store, cleaned up after)', () => {
  let snap: DemoSnapshot;
  let token = '';
  let customerId = 0;
  let storeId = 0;
  let own = 0;
  let foreign = 0;
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const view = (body: object, h: Record<string, string> = auth()) => request(app).post('/api/events/product-view').set(h).send(body);
  const rows = async () => {
    const [r] = await getPool().query<RowDataPacket[]>(
      "SELECT store_id, customer_id, product_id, event_type FROM events WHERE id > ? AND store_id = ? AND event_type = 'product_view'",
      [snap.maxEventId, storeId],
    );
    return r;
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
    const [o] = await getPool().query<RowDataPacket[]>('SELECT id FROM products WHERE store_id = ? AND is_active = 1 LIMIT 1', [storeId]);
    own = Number(o[0]?.id);
    const [f] = await getPool().query<RowDataPacket[]>('SELECT id FROM products WHERE store_id = 1 LIMIT 1');
    foreign = Number(f[0]?.id);
  }, 30_000);

  afterAll(async () => {
    if (ready) {
      await restoreDemo(snap);
      expect((await demoCounts(snap)).events).toBe(0);
    }
    await closeRedis();
    await closePool();
  }, 60_000);

  it('204, one row with store and customer from the token', async () => {
    const r = await view({ productId: own }).expect(204);
    expect(r.text).toBe('');
    const got = await rows();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ store_id: storeId, customer_id: customerId, product_id: own, event_type: 'product_view' });
  });

  it('a product of another store is 404 and writes nothing', async () => {
    const before = (await rows()).length;
    await view({ productId: foreign }).expect(404);
    expect((await rows()).length).toBe(before);
  });

  it('the body cannot name a store or a customer (strict body â†’ 400)', async () => {
    const r = await view({ productId: own, storeId: 1, customerId: 1 }).expect(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('guests send nothing: 401 without a token', async () => {
    await view({ productId: own }, {}).expect(401);
  });

  it('only shoppers: a merchant token is 403', async () => {
    const m = await request(app)
      .post('/api/auth/login')
      .send({ storeSlug: DEMO_SLUG, email: 'merchant201@souqly.test', password: demoPassword() })
      .expect(200);
    await view({ productId: own }, { Authorization: `Bearer ${m.body.token}` }).expect(403);
  });

  it(`rate limited per shopper (${config.PRODUCT_VIEW_RATE_MAX}/window), without writing`, async () => {
    // invalid bodies count against the limit but never reach the database
    let limited = false;
    for (let i = 0; i < config.PRODUCT_VIEW_RATE_MAX + 2 && !limited; i++) {
      const r = await view({});
      limited = r.status === 429;
    }
    expect(limited).toBe(true);
    expect((await rows()).length).toBe(1);
  }, 60_000);
});
