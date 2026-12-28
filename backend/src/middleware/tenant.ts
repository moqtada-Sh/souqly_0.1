import type { Request, RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';
import type { Role } from '../lib/jwt.js';
import { logTenantViolation } from '../lib/security-log.js';
import { trustedStoreId } from '../lib/tenant.js';
import { config } from '../config.js';
import { shardForRead } from '../db/shards.js';

/** 401 without a user (authenticate must run first), 403 FORBIDDEN_ROLE when the role is not allowed. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'TOKEN_MISSING', 'Authentication required'));
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN_ROLE', `This endpoint is for: ${roles.join(', ')}`));
    }
    next();
  };
}

// Names a client might use to try to pick the tenant itself. They are never read; they are removed.
const STORE_KEYS = ['storeId', 'store_id'] as const;
const TENANT_KEYS = ['tenantId', 'tenant_id'] as const;
const HEADERS = { 'x-store-id': 'store', 'x-tenant-id': 'tenant' } as const;

type Bag = Record<string, unknown>;
const isBag = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Remove tenant-looking parameters; log the ones that disagree with the token (param_tampering). */
function stripTenantParams(req: Request, storeId: number, tenantId: number): void {
  const expected = (kind: 'store' | 'tenant') => String(kind === 'store' ? storeId : tenantId);
  const check = (where: string, key: string, value: unknown, kind: 'store' | 'tenant') => {
    if (value === undefined) return;
    const supplied = String(value);
    if (supplied !== expected(kind)) {
      logTenantViolation(req, {
        reason: 'param_tampering',
        targetType: 'store_param',
        targetId: null,
        targetStoreId: kind === 'store' && /^\d+$/.test(supplied) ? Number(supplied) : null,
        param: `${where}.${key}`,
        suppliedValue: supplied.slice(0, 40),
      });
    }
  };
  for (const [where, bag] of [
    ['query', req.query],
    ['body', req.body],
  ] as const) {
    if (!isBag(bag)) continue;
    for (const key of STORE_KEYS) {
      check(where, key, bag[key], 'store');
      Reflect.deleteProperty(bag, key);
    }
    for (const key of TENANT_KEYS) {
      check(where, key, bag[key], 'tenant');
      Reflect.deleteProperty(bag, key);
    }
  }
  for (const [header, kind] of Object.entries(HEADERS)) {
    check('header', header, req.headers[header], kind);
    Reflect.deleteProperty(req.headers, header);
  }
}

/**
 * Builds req.tenant from the verified token ONLY. Admin tokens have no tenant → 403 FORBIDDEN_ROLE;
 * a merchant/customer token without store → 403 TENANT_MISSING. Run after authenticate.
 */
export function tenantScope(): RequestHandler {
  return (req, _res, next) => {
    const u = req.user;
    if (!u) return next(new AppError(401, 'TOKEN_MISSING', 'Authentication required'));
    if (u.role === 'admin') {
      return next(
        new AppError(403, 'FORBIDDEN_ROLE', 'Admin accounts have no store; use the admin endpoints'),
      );
    }
    if (u.storeId === null || u.tenantId === null || (u.role === 'customer' && u.customerId === null)) {
      return next(new AppError(403, 'TENANT_MISSING', 'Token carries no store'));
    }
    stripTenantParams(req, u.storeId, u.tenantId);
    const storeId = trustedStoreId(u.storeId);
    const tenantId = u.tenantId;
    if (!config.SHARDING_ENABLED) {
      // flag off: synchronous and unchanged, no shardId (the primary pools)
      req.tenant = Object.freeze({ storeId, tenantId });
      return next();
    }
    // X1: the shard comes from the directory for the TOKEN's store (layer 2), never from the request
    shardForRead(storeId).then(
      (shardId) => {
        req.tenant = Object.freeze({ storeId, tenantId, ...(shardId === undefined ? {} : { shardId }) });
        next();
      },
      (err: unknown) => next(err),
    );
  };
}
