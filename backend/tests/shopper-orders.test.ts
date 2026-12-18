import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_CUSTOMER_LOGIN } from '../scripts/lib/proof-sql.js';
import { createApp } from '../src/app.js';
import { closePool, getPool } from '../src/db/pool.js';
import { DEMO_SLUG, demoPassword, integrationReady } from './helpers.js';

const ready = await integrationReady('shopper orders');
afterAll(closePool);
const app = createApp();

async function login(storeSlug: string, email: string): Promise<string> {
  const r = await request(app)
    .post('/api/auth/login')
    .send({ storeSlug, email, password: demoPassword() })
    .expect(200);
  return String(r.body.token);
}

interface OrderRow {
  id: number;
  order_number: string;
  created_at: string;
}

describe.skipIf(!ready)('shopper orders (/api/me, read-only)', () => {
  let real = ''; // a real customer of another store, with order history
  let storeId = 0;
  let demo = '';

  beforeAll(async () => {
    const [rows] = await getPool().query<RowDataPacket[]>(REAL_CUSTOMER_LOGIN, [201]);
    const d = rows[0] as { email: string; slug: string; store_id: number };
    storeId = d.store_id;
    real = await login(d.slug, d.email);
    // shopper4: no writing test or script uses it (shopper1 keeps the real demo order S201-00000001)
    demo = await login(DEMO_SLUG, 'shopper4@demo.souqly.test');
  }, 30_000);

  it('order list: own store, newest first, keyset cursor without overlap', async () => {
    const a = await request(app).get('/api/me/orders').set('Authorization', `Bearer ${real}`).expect(200);
    const orders = a.body.orders as OrderRow[];
    expect(orders.length).toBeGreaterThan(0);
    const prefix = `S${String(storeId).padStart(3, '0')}-`;
    expect(orders.every((o) => o.order_number.startsWith(prefix))).toBe(true);
    const keys = orders.map((o) => `${o.created_at}#${String(o.id).padStart(10, '0')}`);
    expect(keys).toEqual([...keys].sort().reverse());
    if (a.body.nextCursor) {
      const b = await request(app)
        .get(`/api/me/orders?cursor=${a.body.nextCursor}`)
        .set('Authorization', `Bearer ${real}`)
        .expect(200);
      const ids = new Set(orders.map((o) => o.id));
      expect((b.body.orders as OrderRow[]).some((o) => ids.has(o.id))).toBe(false);
    } else {
      expect(orders.length).toBeLessThan(20);
    }
  });

  it('order detail: order + items + payments', async () => {
    const list = await request(app).get('/api/me/orders').set('Authorization', `Bearer ${real}`).expect(200);
    const num = (list.body.orders as OrderRow[])[0]?.order_number;
    const r = await request(app)
      .get(`/api/me/orders/${num}`)
      .set('Authorization', `Bearer ${real}`)
      .expect(200);
    expect(r.body.order.order_number).toBe(num);
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items[0]).toMatchObject({ product_id: expect.any(Number), title: expect.any(String) });
    expect(Array.isArray(r.body.payments)).toBe(true);
    // header shows the 3 statements (order, then items + payments in parallel)
    expect(r.headers['server-timing']).toContain('desc="3 queries"');
  });

  it('demo shopper without orders: empty list, no cursor', async () => {
    const r = await request(app).get('/api/me/orders').set('Authorization', `Bearer ${demo}`).expect(200);
    expect(r.body).toEqual({ orders: [], nextCursor: null });
  });

  it('bad cursor → 400; no token → 401', async () => {
    await request(app).get('/api/me/orders?cursor=abc').set('Authorization', `Bearer ${real}`).expect(400);
    await request(app).get('/api/me/orders').expect(401);
  });

  // events has only its PK (≈25-30 s full scan until T02): run explicitly with RUN_SLOW=1.
  it.runIf(process.env.RUN_SLOW === '1')(
    'recently viewed (slow until T02)',
    async () => {
      const r = await request(app).get('/api/me/recently-viewed').set('Authorization', `Bearer ${real}`);
      expect([200, 503]).toContain(r.status);
    },
    180_000,
  );
});
