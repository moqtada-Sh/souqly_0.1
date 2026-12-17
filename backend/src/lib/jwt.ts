import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { AppError } from './errors.js';

export type Role = 'customer' | 'merchant' | 'admin';

/** What a verified token says about the caller. Nothing else about identity is trusted. */
export interface AuthUser {
  id: number;
  role: Role;
  storeId: number | null;
  tenantId: number | null;
  customerId: number | null;
}

const ISSUER = 'souqly';
const AUDIENCE = 'souqly-api';
const ALG = 'HS256';

const Claims = z.object({
  sub: z.string().regex(/^\d+$/),
  role: z.enum(['customer', 'merchant', 'admin']),
  storeId: z.number().int().positive().nullable(),
  tenantId: z.number().int().positive().nullable(),
  customerId: z.number().int().positive().nullable(),
  exp: z.number(),
});

export interface SignedToken {
  token: string;
  expiresAt: string;
}

export function signToken(user: AuthUser): SignedToken {
  const token = jwt.sign(
    { role: user.role, storeId: user.storeId, tenantId: user.tenantId, customerId: user.customerId },
    config.JWT_SECRET,
    {
      algorithm: ALG,
      issuer: ISSUER,
      audience: AUDIENCE,
      subject: String(user.id),
      // config validates the format loosely ("2h", "30m", seconds); jsonwebtoken's type is a template literal.
      expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    },
  );
  const { exp } = jwt.decode(token) as { exp: number };
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

/** Verify signature (HS256 only: "none" and RS/ES tokens are rejected), issuer, audience, expiry, claim shape. */
export function verifyToken(token: string): AuthUser {
  let payload: unknown;
  try {
    payload = jwt.verify(token, config.JWT_SECRET, {
      algorithms: [ALG],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) throw new AppError(401, 'TOKEN_EXPIRED', 'Token expired');
    throw new AppError(401, 'TOKEN_INVALID', 'Token is invalid');
  }
  const c = Claims.safeParse(payload);
  if (!c.success) throw new AppError(401, 'TOKEN_INVALID', 'Token claims are invalid');
  return {
    id: Number(c.data.sub),
    role: c.data.role,
    storeId: c.data.storeId,
    tenantId: c.data.tenantId,
    customerId: c.data.customerId,
  };
}

export const JWT_SETTINGS = { ISSUER, AUDIENCE, ALG } as const;
