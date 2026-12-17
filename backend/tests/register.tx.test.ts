import type { RowDataPacket } from 'mysql2/promise';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool, getPool } from '../src/db/pool.js';
import { AppError } from '../src/lib/errors.js';
import { registerRepo } from '../src/modules/auth/auth.repo.js';
import { register } from '../src/modules/auth/auth.service.js';
import { DEMO_SLUG, integrationReady } from './helpers.js';

const ready = await integrationReady('register transaction');
const run = Date.now();
const email = (tag: string) => `test+${run}-${tag}@demo.souqly.test`;
const base = { storeSlug: DEMO_SLUG, password: 'Secret-pass-123', firstName: 'Test', lastName: 'Runner' };

// Test-only cleanup: exactly the rows this file created (demo store, test+ emails), users before customers (FK).
const DEMO_ID = `(SELECT id FROM stores WHERE slug = '${DEMO_SLUG}')`;
const PATTERN = `test+${run}-%@demo.souqly.test`;
async function countCustomers(e: string): Promise<number> {
  const [r] = await getPool().query<(RowDataPacket & { n: number })[]>(
    `SELECT COUNT(*) AS n FROM customers WHERE store_id = ${DEMO_ID} AND email = ?`,
    [e],
  );
  return Number(r[0]?.n);
}

afterAll(async () => {
  if (ready) {
    await getPool().query(`DELETE FROM users WHERE store_id = ${DEMO_ID} AND email LIKE ?`, [PATTERN]);
    await getPool().query(`DELETE FROM customers WHERE store_id = ${DEMO_ID} AND email LIKE ?`, [PATTERN]);
  }
  await closePool();
});

describe.skipIf(!ready)('POST /api/auth/register (one transaction, demo store only)', () => {
  const app = createApp();

  it('happy path: 201, token works, the new account can log in', async () => {
    const r = await request(app)
      .post('/api/auth/register')
      .send({ ...base, email: email('ok'), city: 'Jenin' });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ role: 'customer', storeId: 201, email: email('ok') });
    expect(r.body.user.customerId).toEqual(expect.any(Number));
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${r.body.token}`);
    expect(me.body.user.customerId).toBe(r.body.user.customerId);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ storeSlug: DEMO_SLUG, email: email('ok'), password: base.password });
    expect(login.status).toBe(200);
  });

  it('same email again → 409 EMAIL_TAKEN', async () => {
    const r = await request(app)
      .post('/api/auth/register')
      .send({ ...base, email: email('ok') });
    expect([r.status, r.body.error.code]).toEqual([409, 'EMAIL_TAKEN']);
  });

  it('an existing customer email is NOT linked to a new login (no account takeover) → 409', async () => {
    const r = await request(app)
      .post('/api/auth/register')
      .send({ ...base, email: 'shopper2@demo.souqly.test' });
    expect([r.status, r.body.error.code]).toEqual([409, 'EMAIL_TAKEN']);
  });

  it('weak password and unknown store are refused', async () => {
    const weak = await request(app)
      .post('/api/auth/register')
      .send({ ...base, email: email('weak'), password: 'short1' });
    expect([weak.status, weak.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    const store = await request(app)
      .post('/api/auth/register')
      .send({ ...base, storeSlug: 'no-such-store-xyz', email: email('nostore') });
    expect([store.status, store.body.error.code]).toEqual([404, 'STORE_NOT_FOUND']);
  });

  it('a failure after the customers insert rolls everything back (no orphan customer)', async () => {
    const e = email('rollback');
    const failing = {
      ...registerRepo,
      insertCustomerUser: async () => {
        throw new Error('injected failure after customers insert');
      },
    };
    await expect(
      register({ ...base, email: e, phone: null, city: null }, undefined, failing),
    ).rejects.toThrow('injected failure');
    expect(await countCustomers(e)).toBe(0);
  });

  it('two concurrent registrations of one email: exactly one 201, one 409', async () => {
    const e = email('race');
    const [a, b] = await Promise.all([
      request(app)
        .post('/api/auth/register')
        .send({ ...base, email: e }),
      request(app)
        .post('/api/auth/register')
        .send({ ...base, email: e }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await countCustomers(e)).toBe(1);
  });

  it('the service maps a duplicate-key race to AppError 409', async () => {
    const dup = Object.assign(new Error('Duplicate entry'), { errno: 1062, code: 'ER_DUP_ENTRY' });
    const failing = { ...registerRepo, insertCustomer: async () => Promise.reject(dup) };
    const err = await register(
      { ...base, email: email('dup'), phone: null, city: null },
      undefined,
      failing,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('EMAIL_TAKEN');
  });
});
