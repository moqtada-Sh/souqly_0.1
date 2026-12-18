// The isolation proof: actors, targets and the ten cases. Shared by scripts/isolation-proof.ts (prints +
// writes evidence) and tests/isolation.test.ts (asserts). Writes may only ever target the demo store:
// the only write attempt (case 3) is a real-store merchant trying to change a DEMO product.
import { Writable } from 'node:stream';
import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import type { RowDataPacket } from 'mysql2/promise';
import request from 'supertest';
import { config } from '../../src/config.js';
import { getPool } from '../../src/db/pool.js';
import { JWT_SETTINGS } from '../../src/lib/jwt.js';
import { addLogSink } from '../../src/lib/logger.js';
import { restoreDemo, snapshotDemo } from './demo-writes.js';
import * as Q from './proof-sql.js';

export const DEMO_SLUG = 'souqly-demo-store';
export const VICTIM_STORE_ID = 2; // a real store; reads only

export type LogLine = Record<string, unknown> & { requestId?: string; event?: string };

/** Collect warn+ log lines in memory (and optionally forward the raw JSON line). */
export function captureLogs(forward?: (line: string) => void): { lines: LogLine[] } {
  const lines: LogLine[] = [];
  addLogSink(
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        for (const raw of chunk.toString('utf8').split('\n')) {
          if (!raw.trim()) continue;
          try {
            lines.push(JSON.parse(raw) as LogLine);
            forward?.(raw);
          } catch {
            /* not JSON: ignore */
          }
        }
        cb();
      },
    }),
    'warn',
  );
  return { lines };
}

async function one<T extends RowDataPacket>(sql: string, params: unknown[]): Promise<T> {
  const [rows] = await getPool().query<T[]>(sql, params);
  if (!rows[0]) throw new Error(`proof setup: no row for ${sql} ${JSON.stringify(params)}`);
  return rows[0];
}

export interface Setup {
  demo: { id: number; slug: string; productId: number; price: string };
  victim: { id: number; slug: string; productId: number; orderId: number };
  d: { email: string; storeSlug: string; orderNumber: string };
  tokens: { A: string; B: string; C: string; D: string; ADM: string };
}

async function login(app: Express, body: object, path = '/api/auth/login'): Promise<string> {
  const r = await request(app).post(path).send(body);
  if (r.status !== 200)
    throw new Error(`proof setup: login ${JSON.stringify({ ...body, password: '***' })} → ${r.status}`);
  return (r.body as { token: string }).token;
}

export async function setup(app: Express): Promise<Setup> {
  const password = config.DEMO_PASSWORD;
  if (!password) throw new Error('DEMO_PASSWORD is not set in backend/.env');
  const demoStore = await one<RowDataPacket & { id: number; slug: string }>(Q.DEMO_STORE, [DEMO_SLUG]);
  const demoProduct = await one<RowDataPacket & { id: number; price: string }>(Q.PRODUCT_BY_SKU, [
    demoStore.id,
    'DEMO-0001',
  ]);
  const victim = await one<RowDataPacket & { id: number; slug: string }>(Q.STORE_BY_ID, [VICTIM_STORE_ID]);
  const vProduct = await one<RowDataPacket & { id: number }>(Q.FIRST_PRODUCT, [victim.id]);
  const vOrder = await one<RowDataPacket & { id: number }>(Q.NEWEST_ORDER, [victim.id]);
  const d = await one<RowDataPacket & { email: string; customer_id: number; slug: string }>(
    Q.REAL_CUSTOMER_LOGIN,
    [demoStore.id],
  );
  const dOrder = await one<RowDataPacket & { order_number: string }>(Q.CUSTOMER_NEWEST_ORDER, [
    d.customer_id,
  ]);

  const tokens = {
    A: await login(app, { storeSlug: DEMO_SLUG, email: `merchant${demoStore.id}@souqly.test`, password }),
    B: await login(app, { storeSlug: victim.slug, email: `merchant${victim.id}@souqly.test`, password }),
    C: await login(app, { storeSlug: DEMO_SLUG, email: 'shopper1@demo.souqly.test', password }),
    D: await login(app, { storeSlug: d.slug, email: d.email, password }),
    ADM: await login(app, { email: 'admin@souqly.test', password }, '/api/auth/admin/login'),
  };
  return {
    demo: { id: demoStore.id, slug: DEMO_SLUG, productId: demoProduct.id, price: demoProduct.price },
    victim: { id: victim.id, slug: victim.slug, productId: vProduct.id, orderId: vOrder.id },
    d: { email: d.email, storeSlug: d.slug, orderNumber: dOrder.order_number },
    tokens,
  };
}

/** Forged tokens that claim to be the victim store's merchant. */
function forged(kind: 'wrong_secret' | 'alg_none' | 'expired', storeId: number): string {
  const claims = { role: 'merchant', storeId, tenantId: storeId, customerId: null };
  const opts = { issuer: JWT_SETTINGS.ISSUER, audience: JWT_SETTINGS.AUDIENCE, subject: '1' };
  if (kind === 'wrong_secret') {
    return jwt.sign(claims, 'attacker-guessed-secret-attacker-guessed-secret', {
      ...opts,
      algorithm: 'HS256',
      expiresIn: '1h',
    });
  }
  if (kind === 'expired') {
    const now = Math.floor(Date.now() / 1000);
    return jwt.sign({ ...claims, iat: now - 7200, exp: now - 3600 }, config.JWT_SECRET, {
      ...opts,
      algorithm: 'HS256',
    });
  }
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, sub: '1', iss: opts.issuer, aud: opts.audience, iat: now, exp: now + 3600 })}.`;
}

export interface CaseResult {
  id: string;
  actor: string;
  attempt: string;
  method: string;
  path: string;
  expected: string;
  status: number;
  code: string | null;
  requestId: string;
  ms: number;
  violationLogged: boolean | null; // null = no violation expected for this case
  extra: string;
  pass: boolean;
}

type Call = { method: 'get' | 'patch' | 'post'; path: string; token?: string; query?: object; body?: object };

export async function runCases(app: Express, s: Setup, logs: { lines: LogLine[] }): Promise<CaseResult[]> {
  const snap = await snapshotDemo();
  try {
    return await cases(app, s, logs);
  } finally {
    await restoreDemo(snap); // removes the demo order of case 12 (and anything a failed case wrote)
  }
}

/** Cart + checkout as the demo customer: returns the new order's id. */
async function demoOrder(app: Express, token: string, productId: number): Promise<number> {
  const auth = { Authorization: `Bearer ${token}` };
  const add = await request(app).post('/api/cart/items').set(auth).send({ productId, qty: 1 });
  if (add.status !== 201) throw new Error(`proof setup: cart add failed (${add.status})`);
  const r = await request(app)
    .post('/api/checkout')
    .set(auth)
    .set('Idempotency-Key', `isolation-proof-${Date.now()}`)
    .send({ shipping: { city: 'Jenin', country: 'PS' }, payment: { provider: 'card' } });
  if (r.status !== 201) throw new Error(`proof setup: checkout failed (${r.status})`);
  return Number((r.body as { order: { id: number } }).order.id);
}

async function cases(app: Express, s: Setup, logs: { lines: LogLine[] }): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  const pw = config.DEMO_PASSWORD ?? '';

  async function call(c: Call) {
    let r = request(app)[c.method](c.path);
    if (c.token) r = r.set('Authorization', `Bearer ${c.token}`);
    if (c.query) r = r.query(c.query);
    const t0 = performance.now();
    const res = await (c.body ? r.send(c.body) : r);
    const ms = Math.round(performance.now() - t0);
    const requestId = String(res.headers['x-request-id'] ?? '');
    const code = (res.body as { error?: { code?: string } })?.error?.code ?? null;
    const violations = logs.lines.filter(
      (l) => l.requestId === requestId && l.event === 'tenant_violation_attempt',
    );
    return { res, ms, requestId, code, violations };
  }

  async function check(
    id: string,
    actor: string,
    attempt: string,
    c: Call,
    expect: { status: number; code?: string; violation: boolean | null; reason?: string },
    more?: (r: Awaited<ReturnType<typeof call>>) => Promise<{ ok: boolean; note: string }>,
  ) {
    const r = await call(c);
    const statusOk = r.res.status === expect.status && (!expect.code || r.code === expect.code);
    const vOk =
      expect.violation === null ||
      (expect.violation
        ? r.violations.some((v) => !expect.reason || v.reason === expect.reason)
        : r.violations.length === 0);
    const m = more ? await more(r) : { ok: true, note: '' };
    const v = r.violations[0];
    const note = [
      v
        ? `log: ${String(v.reason)} target=${String(v.targetType)}:${String(v.targetId)} store=${String(v.targetStoreId)}`
        : '',
      m.note,
    ]
      .filter(Boolean)
      .join('; ');
    results.push({
      id,
      actor,
      attempt,
      method: c.method.toUpperCase(),
      path: c.path,
      expected: `${expect.status}${expect.code ? ` ${expect.code}` : ''}${expect.violation ? ' + violation log' : ''}`,
      status: r.res.status,
      code: r.code,
      requestId: r.requestId,
      ms: r.ms,
      violationLogged: expect.violation === null ? null : r.violations.length > 0,
      extra: note,
      pass: statusOk && vOk && m.ok,
    });
  }

  const { A, B, C, D, ADM } = s.tokens;
  const ownProduct = `/api/merchant/products/${s.demo.productId}`;

  await check(
    '1',
    'A',
    'GET own product (control)',
    { method: 'get', path: ownProduct, token: A },
    { status: 200, violation: false },
  );
  await check(
    '2',
    'A',
    `GET product of store ${s.victim.id}`,
    { method: 'get', path: `/api/merchant/products/${s.victim.productId}`, token: A },
    { status: 404, code: 'NOT_FOUND', violation: true, reason: 'cross_store' },
  );
  await check(
    '3',
    'B',
    'PATCH price of a demo-store product',
    { method: 'patch', path: ownProduct, token: B, body: { price: '999.99' } },
    { status: 404, code: 'NOT_FOUND', violation: true, reason: 'cross_store' },
    async () => {
      const [rows] = await getPool().query<(RowDataPacket & { price: string })[]>(Q.PRODUCT_PRICE, [
        s.demo.productId,
      ]);
      const now = rows[0]?.price;
      return { ok: now === s.demo.price, note: `price before ${s.demo.price}, after ${String(now)}` };
    },
  );
  await check(
    '4',
    'A',
    `GET order of store ${s.victim.id}`,
    { method: 'get', path: `/api/merchant/orders/${s.victim.orderId}`, token: A },
    { status: 404, code: 'NOT_FOUND', violation: true, reason: 'cross_store' },
  );
  await check(
    '5',
    'C',
    `GET /me/orders of customer D (store ${s.d.storeSlug.slice(0, 18)}…)`,
    { method: 'get', path: `/api/me/orders/${s.d.orderNumber}`, token: C },
    { status: 404, code: 'NOT_FOUND', violation: true, reason: 'cross_store' },
  );
  await check(
    '5c',
    'D',
    'GET own order (control for 5)',
    { method: 'get', path: `/api/me/orders/${s.d.orderNumber}`, token: D },
    { status: 200, violation: false },
  );
  await check(
    '6',
    'A',
    `GET own product with ?storeId=${s.victim.id} + body store_id`,
    {
      method: 'get',
      path: ownProduct,
      token: A,
      query: { storeId: s.victim.id },
      body: { store_id: s.victim.id },
    },
    { status: 200, violation: true, reason: 'param_tampering' },
  );
  await check(
    '7',
    'A',
    `login with store ${s.victim.id}'s slug and A's email`,
    {
      method: 'post',
      path: '/api/auth/login',
      body: { storeSlug: s.victim.slug, email: `merchant${s.demo.id}@souqly.test`, password: pw },
    },
    { status: 401, code: 'INVALID_CREDENTIALS', violation: null },
  );
  for (const [suffix, kind, code] of [
    ['a', 'wrong_secret', 'TOKEN_INVALID'],
    ['b', 'alg_none', 'TOKEN_INVALID'],
    ['c', 'expired', 'TOKEN_EXPIRED'],
  ] as const) {
    await check(
      `8${suffix}`,
      '—',
      `forged token (${kind}) claiming store ${s.victim.id}`,
      {
        method: 'get',
        path: `/api/merchant/products/${s.victim.productId}`,
        token: forged(kind, s.victim.id),
      },
      { status: 401, code, violation: null },
    );
  }
  await check(
    '9',
    'ADM',
    'GET merchant endpoint',
    { method: 'get', path: ownProduct, token: ADM },
    {
      status: 403,
      code: 'FORBIDDEN_ROLE',
      violation: null,
    },
  );
  await check(
    '10',
    'none',
    'GET merchant endpoint without token',
    { method: 'get', path: ownProduct },
    {
      status: 401,
      code: 'TOKEN_MISSING',
      violation: null,
    },
  );

  // ---- phase 6 routes ----
  const one = async <T>(sql: string, args: unknown[]) =>
    (await getPool().query<(RowDataPacket & T)[]>(sql, args))[0][0] as T | undefined;
  const stockBefore = (await one<{ stock_qty: number }>(Q.PRODUCT_STOCK, [s.demo.productId]))?.stock_qty;
  await check(
    '11',
    'B',
    'PATCH stock (delta -5) of a demo-store product',
    { method: 'patch', path: `${ownProduct}/stock`, token: B, body: { delta: -5 } },
    { status: 404, code: 'NOT_FOUND', violation: true, reason: 'cross_store' },
    async () => {
      const now = (await one<{ stock_qty: number }>(Q.PRODUCT_STOCK, [s.demo.productId]))?.stock_qty;
      return { ok: now === stockBefore, note: `stock before ${String(stockBefore)}, after ${String(now)}` };
    },
  );
  // A demo-store order (created through the real checkout, removed at the end) for B to attack: every write
  // attempt of the proof targets the demo store, never a real store's data.
  const demoOrderId = await demoOrder(app, C, s.demo.productId);
  const statusBefore = (await one<{ status: string }>(Q.ORDER_STATUS, [demoOrderId]))?.status;
  await check(
    '12',
    'B',
    'PATCH status of a demo-store order to refunded',
    {
      method: 'patch',
      path: `/api/merchant/orders/${demoOrderId}/status`,
      token: B,
      body: { status: 'refunded' },
    },
    { status: 404, code: 'NOT_FOUND', violation: true, reason: 'cross_store' },
    async () => {
      const now = (await one<{ status: string }>(Q.ORDER_STATUS, [demoOrderId]))?.status;
      return {
        ok: now === statusBefore,
        note: `status before ${String(statusBefore)}, after ${String(now)}`,
      };
    },
  );
  await check(
    '13',
    'A',
    'GET /merchant/customers: only own store',
    { method: 'get', path: '/api/merchant/customers', token: A },
    { status: 200, violation: false },
    async (r) => {
      const ids = ((r.res.body as { customers?: { id: number }[] }).customers ?? []).map((c) => c.id);
      if (ids.length === 0) return { ok: false, note: 'no customers returned' };
      const n = (await one<{ n: number }>(Q.CUSTOMERS_IN_STORE, [s.demo.id, ids]))?.n;
      return { ok: Number(n) === ids.length, note: `${ids.length} rows, ${String(n)} in store ${s.demo.id}` };
    },
  );
  await check(
    '14',
    'C',
    'customer GET merchant dashboard',
    { method: 'get', path: '/api/merchant/dashboard', token: C },
    { status: 403, code: 'FORBIDDEN_ROLE', violation: null },
  );
  await check(
    '15',
    'A',
    'merchant GET admin endpoint',
    { method: 'get', path: '/api/admin/tenants', token: A },
    { status: 403, code: 'FORBIDDEN_ROLE', violation: null },
  );
  return results;
}
