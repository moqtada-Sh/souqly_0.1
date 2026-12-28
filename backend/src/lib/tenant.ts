import type { Request } from 'express';
import { AppError } from './errors.js';

/**
 * A store id that came from a verified token. The brand makes it impossible to pass a plain
 * number (e.g. one read from req.params) where a tenant is expected: it does not type-check.
 */
export type StoreId = number & { readonly __brand: 'StoreId' };

/** The tenant of the current request. Repository functions on tenant-owned tables take it first. */
export interface TenantCtx {
  readonly storeId: StoreId;
  readonly tenantId: number;
  /**
   * X1: the shard that serves this store, set by tenantScope() from the directory (never from the request). Absent
   * while SHARDING_ENABLED=false: repositories then use the primary pools exactly as before (db/shards.ts poolFor).
   */
  readonly shardId?: number;
}

/** Only middleware/tenant.ts (from the token) and trusted server code may mint a StoreId. */
export function trustedStoreId(id: number): StoreId {
  if (!Number.isInteger(id) || id <= 0) throw new Error(`invalid store id ${id}`);
  return id as StoreId;
}

/** The tenant set by tenantScope(); a route that forgot the middleware fails loudly, not open. */
export function tenantOf(req: Request): TenantCtx {
  if (!req.tenant) throw new AppError(500, 'TENANT_SCOPE_MISSING', 'Route is missing tenantScope()');
  return req.tenant;
}
