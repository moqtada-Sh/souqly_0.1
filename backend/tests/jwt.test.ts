import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { AppError } from '../src/lib/errors.js';
import { JWT_SETTINGS, signToken, verifyToken, type AuthUser } from '../src/lib/jwt.js';

const merchant: AuthUser = { id: 7, role: 'merchant', storeId: 201, tenantId: 181, customerId: null };
const opts = { issuer: JWT_SETTINGS.ISSUER, audience: JWT_SETTINGS.AUDIENCE, subject: '7' };
const claims = { role: 'merchant', storeId: 201, tenantId: 181, customerId: null };

function codeOf(fn: () => unknown): string {
  try {
    fn();
    return 'no error';
  } catch (e) {
    return e instanceof AppError ? `${e.status} ${e.code}` : 'other error';
  }
}

describe('jwt', () => {
  it('signs and verifies a token round trip', () => {
    const { token, expiresAt } = signToken(merchant);
    expect(verifyToken(token)).toEqual(merchant);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects a token whose payload was edited (store changed)', () => {
    const [h, , s] = signToken(merchant).token.split('.');
    const p = Buffer.from(
      JSON.stringify({ ...claims, storeId: 2, sub: '7', iss: 'souqly', aud: 'souqly-api' }),
    ).toString('base64url');
    expect(codeOf(() => verifyToken(`${h}.${p}.${s}`))).toBe('401 TOKEN_INVALID');
  });

  it('rejects a wrong secret, a wrong algorithm and alg "none"', () => {
    const wrongSecret = jwt.sign(claims, 'x'.repeat(40), { ...opts, algorithm: 'HS256', expiresIn: '1h' });
    const hs512 = jwt.sign(claims, config.JWT_SECRET, { ...opts, algorithm: 'HS512', expiresIn: '1h' });
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, sub: '7', iss: 'souqly', aud: 'souqly-api' })}.`;
    expect(codeOf(() => verifyToken(wrongSecret))).toBe('401 TOKEN_INVALID');
    expect(codeOf(() => verifyToken(hs512))).toBe('401 TOKEN_INVALID');
    expect(codeOf(() => verifyToken(none))).toBe('401 TOKEN_INVALID');
  });

  it('distinguishes an expired token', () => {
    const now = Math.floor(Date.now() / 1000);
    const t = jwt.sign({ ...claims, iat: now - 100, exp: now - 10 }, config.JWT_SECRET, {
      ...opts,
      algorithm: 'HS256',
    });
    expect(codeOf(() => verifyToken(t))).toBe('401 TOKEN_EXPIRED');
  });

  it('rejects the wrong audience or issuer', () => {
    const aud = jwt.sign(claims, config.JWT_SECRET, {
      ...opts,
      audience: 'other-api',
      algorithm: 'HS256',
      expiresIn: '1h',
    });
    const iss = jwt.sign(claims, config.JWT_SECRET, {
      ...opts,
      issuer: 'evil',
      algorithm: 'HS256',
      expiresIn: '1h',
    });
    expect(codeOf(() => verifyToken(aud))).toBe('401 TOKEN_INVALID');
    expect(codeOf(() => verifyToken(iss))).toBe('401 TOKEN_INVALID');
  });

  it('rejects well-signed tokens with bad claims (unknown role, string store id)', () => {
    const role = jwt.sign({ ...claims, role: 'root' }, config.JWT_SECRET, {
      ...opts,
      algorithm: 'HS256',
      expiresIn: '1h',
    });
    const store = jwt.sign({ ...claims, storeId: '2' }, config.JWT_SECRET, {
      ...opts,
      algorithm: 'HS256',
      expiresIn: '1h',
    });
    expect(codeOf(() => verifyToken(role))).toBe('401 TOKEN_INVALID');
    expect(codeOf(() => verifyToken(store))).toBe('401 TOKEN_INVALID');
  });
});
