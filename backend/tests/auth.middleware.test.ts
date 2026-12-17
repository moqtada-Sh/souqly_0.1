import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { signToken } from '../src/lib/jwt.js';
import { authenticate, optionalAuth } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errors.js';
import { requestContext } from '../src/middleware/requestContext.js';

function app() {
  const a = express();
  a.use(requestContext);
  a.get('/required', authenticate, (req, res) => res.json({ user: req.user }));
  a.get('/optional', optionalAuth, (req, res) => res.json({ user: req.user ?? null }));
  a.use(errorHandler);
  return a;
}
const token = signToken({ id: 5, role: 'customer', storeId: 201, tenantId: 181, customerId: 99 }).token;

describe('authenticate / optionalAuth', () => {
  it('no header → 401 TOKEN_MISSING with WWW-Authenticate', async () => {
    const r = await request(app()).get('/required');
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('TOKEN_MISSING');
    expect(r.headers['www-authenticate']).toContain('Bearer');
  });

  it('wrong scheme or garbage → 401 TOKEN_INVALID', async () => {
    for (const h of [`Basic ${token}`, 'Bearer not-a-jwt', `Bearer ${token}x.y`]) {
      const r = await request(app()).get('/required').set('Authorization', h);
      expect(r.status, h).toBe(401);
      expect(r.body.error.code).toBe('TOKEN_INVALID');
    }
  });

  it('valid token → req.user from the token', async () => {
    const r = await request(app()).get('/required').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body.user).toEqual({ id: 5, role: 'customer', storeId: 201, tenantId: 181, customerId: 99 });
  });

  it('optionalAuth: anonymous passes, a bad token is still 401', async () => {
    expect((await request(app()).get('/optional')).body.user).toBeNull();
    const bad = await request(app()).get('/optional').set('Authorization', 'Bearer a.b.c');
    expect(bad.status).toBe(401);
  });
});
