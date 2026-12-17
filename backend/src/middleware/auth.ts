import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';
import { verifyToken, type AuthUser } from '../lib/jwt.js';

const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*)$/;

function fail(res: Parameters<RequestHandler>[1], code: string, message: string): AppError {
  res.setHeader('WWW-Authenticate', `Bearer error="invalid_token"`);
  return new AppError(401, code, message);
}

/**
 * Required authentication: `Authorization: Bearer <jwt>` → req.user.
 * 401 TOKEN_MISSING (no header) · TOKEN_INVALID (bad scheme/shape, signature, alg, iss/aud, claims) · TOKEN_EXPIRED.
 */
export const authenticate: RequestHandler = (req, res, next) => {
  const header = req.get('authorization');
  if (!header) return next(fail(res, 'TOKEN_MISSING', 'Authentication required'));
  const m = BEARER.exec(header.trim());
  if (!m?.[1]) return next(fail(res, 'TOKEN_INVALID', 'Authorization header must be "Bearer <token>"'));
  try {
    req.user = verifyToken(m[1]);
    next();
  } catch (err) {
    if (err instanceof AppError) res.setHeader('WWW-Authenticate', `Bearer error="invalid_token"`);
    next(err);
  }
};

/** Like authenticate, but a request without the header continues anonymously. A bad token is still 401. */
export const optionalAuth: RequestHandler = (req, res, next) => {
  if (!req.get('authorization')) return next();
  authenticate(req, res, next);
};

/** The authenticated user; use only behind authenticate (fails loudly if the middleware is missing). */
export function userOf(req: Parameters<RequestHandler>[0]): AuthUser {
  if (!req.user) throw new AppError(500, 'AUTH_MISSING', 'Route is missing authenticate');
  return req.user;
}
