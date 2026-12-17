import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool } from '../src/db/pool.js';
import { DEMO_SLUG, demoPassword, integrationReady } from './helpers.js';

const ready = await integrationReady('auth routes');
afterAll(closePool);

describe.skipIf(!ready)('auth routes (real server, demo store)', () => {
  const app = createApp();
  const pw = demoPassword();
  const login = (body: object) => request(app).post('/api/auth/login').send(body);

  it('merchant login → token + user (no password hash); /me returns the store', async () => {
    const r = await login({ storeSlug: DEMO_SLUG, email: 'MERCHANT201@souqly.test ', password: pw });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({
      role: 'merchant',
      email: 'merchant201@souqly.test',
      storeId: 201,
      customerId: null,
    });
    expect(JSON.stringify(r.body)).not.toContain('password');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${r.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.store).toMatchObject({ id: 201, slug: DEMO_SLUG });
  });

  it('customer login carries the customer id', async () => {
    const r = await login({ storeSlug: DEMO_SLUG, email: 'shopper1@demo.souqly.test', password: pw });
    expect(r.status).toBe(200);
    expect(r.body.user.role).toBe('customer');
    expect(r.body.user.customerId).toEqual(expect.any(Number));
  });

  it('admin logs in only through /admin/login', async () => {
    const ok = await request(app)
      .post('/api/auth/admin/login')
      .send({ email: 'admin@souqly.test', password: pw });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ role: 'admin', storeId: null });
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ok.body.token}`);
    expect([me.status, me.body.store]).toEqual([200, null]);
    const viaStore = await login({ storeSlug: DEMO_SLUG, email: 'admin@souqly.test', password: pw });
    expect(viaStore.status).toBe(401);
    const merchantAsAdmin = await request(app)
      .post('/api/auth/admin/login')
      .send({ email: 'merchant201@souqly.test', password: pw });
    expect(merchantAsAdmin.status).toBe(401);
  });

  it('wrong password, unknown user, unknown store → the same 401 INVALID_CREDENTIALS', async () => {
    const cases = [
      { storeSlug: DEMO_SLUG, email: 'merchant201@souqly.test', password: 'wrong-password-1' },
      { storeSlug: DEMO_SLUG, email: 'nobody@demo.souqly.test', password: pw },
      { storeSlug: 'no-such-store-xyz', email: 'merchant201@souqly.test', password: pw },
    ];
    const bodies = [];
    for (const c of cases) {
      const r = await login(c);
      expect(r.status).toBe(401);
      bodies.push({ code: r.body.error.code, message: r.body.error.message });
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
    expect(bodies[0]?.code).toBe('INVALID_CREDENTIALS');
  });

  it('validation errors → 400 VALIDATION_FAILED', async () => {
    const r = await login({ storeSlug: 'Bad Slug!', email: 'not-an-email', password: '' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('login limiter: the 11th attempt for one email from one IP → 429 RATE_LIMITED', async () => {
    const fresh = createApp(); // own limiter store
    const body = { storeSlug: DEMO_SLUG, email: 'ratelimit-probe@demo.souqly.test', password: 'x' };
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++)
      statuses.push((await request(fresh).post('/api/auth/login').send(body)).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
