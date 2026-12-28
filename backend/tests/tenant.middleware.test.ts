import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { signToken, type AuthUser } from '../src/lib/jwt.js';
import { authenticate } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errors.js';
import { requestContext } from '../src/middleware/requestContext.js';
import { requireRole, tenantScope } from '../src/middleware/tenant.js';
import { captureLogs } from '../scripts/lib/isolation.js';

const logs = captureLogs();

function app() {
  const a = express();
  a.use(requestContext);
  a.use(express.json());
  a.all('/scoped', authenticate, tenantScope(), (req, res) =>
    res.json({
      tenant: req.tenant,
      query: req.query,
      body: req.body,
      storeHeader: req.get('x-store-id') ?? null,
    }),
  );
  a.get('/merchant-only', authenticate, requireRole('merchant'), (_req, res) => res.json({ ok: true }));
  a.use(errorHandler);
  return a;
}
const tok = (u: Partial<AuthUser>) =>
  `Bearer ${signToken({ id: 1, role: 'merchant', storeId: 201, tenantId: 181, customerId: null, ...u }).token}`;

// with SHARDING_ENABLED=true the context also names the store's shard (all stores on shard 0 until a move)
const TENANT_201 = { storeId: 201, tenantId: 181, ...(config.SHARDING_ENABLED ? { shardId: 0 } : {}) };

describe('tenantScope', () => {
  it('builds the tenant from the token only', async () => {
    const r = await request(app()).get('/scoped').set('Authorization', tok({}));
    expect(r.status).toBe(200);
    expect(r.body.tenant).toEqual(TENANT_201);
  });

  it('strips store/tenant params from query, body and headers and logs the tampering', async () => {
    const r = await request(app())
      .post('/scoped?storeId=2&keep=1')
      .set('Authorization', tok({}))
      .set('X-Store-Id', '2')
      .send({ store_id: 2, tenantId: 99, name: 'x' });
    expect(r.status).toBe(200);
    expect(r.body.tenant).toEqual(TENANT_201);
    expect(r.body.query).toEqual({ keep: '1' });
    expect(r.body.body).toEqual({ name: 'x' });
    expect(r.body.storeHeader).toBeNull();
    const mine = logs.lines.filter((l) => l.requestId === r.headers['x-request-id']);
    expect(mine.map((l) => l.param).sort()).toEqual([
      'body.store_id',
      'body.tenantId',
      'header.x-store-id',
      'query.storeId',
    ]);
    expect(mine.every((l) => l.event === 'tenant_violation_attempt' && l.reason === 'param_tampering')).toBe(
      true,
    );
  });

  it('a param equal to the token store is removed without a violation', async () => {
    const r = await request(app()).get('/scoped?storeId=201').set('Authorization', tok({}));
    expect(r.body.query).toEqual({});
    expect(logs.lines.some((l) => l.requestId === r.headers['x-request-id'])).toBe(false);
  });

  it('admin token → 403 FORBIDDEN_ROLE; token without store → 403 TENANT_MISSING', async () => {
    const adm = await request(app())
      .get('/scoped')
      .set('Authorization', tok({ role: 'admin', storeId: null, tenantId: null }));
    expect([adm.status, adm.body.error.code]).toEqual([403, 'FORBIDDEN_ROLE']);
    const noStore = await request(app())
      .get('/scoped')
      .set('Authorization', tok({ storeId: null }));
    expect([noStore.status, noStore.body.error.code]).toEqual([403, 'TENANT_MISSING']);
    const custNoId = await request(app())
      .get('/scoped')
      .set('Authorization', tok({ role: 'customer', customerId: null }));
    expect([custNoId.status, custNoId.body.error.code]).toEqual([403, 'TENANT_MISSING']);
  });
});

describe('requireRole', () => {
  it('403 FORBIDDEN_ROLE for another role, 200 for the right one', async () => {
    const c = await request(app())
      .get('/merchant-only')
      .set('Authorization', tok({ role: 'customer', customerId: 9 }));
    expect([c.status, c.body.error.code]).toEqual([403, 'FORBIDDEN_ROLE']);
    expect((await request(app()).get('/merchant-only').set('Authorization', tok({}))).status).toBe(200);
  });
});
