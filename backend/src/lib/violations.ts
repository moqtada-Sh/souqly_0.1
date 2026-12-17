import type { Request } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { getPool } from '../db/pool.js';
import * as SQL from '../sql/security.js';
import { logTenantViolation } from './security-log.js';
import type { TenantCtx } from './tenant.js';

// Called AFTER a request was refused with 404 (cross-store access is never 403: a 403 would confirm
// that the id exists). The lookup feeds the log line only; a lookup error never changes the response.

type OwnerRow = RowDataPacket & { store_id: number };

async function ownerOf(sql: string, id: number): Promise<number | null> {
  const [rows] = await getPool().query<OwnerRow[]>(sql, [id]);
  return rows[0]?.store_id ?? null;
}

async function report(req: Request, t: TenantCtx, targetType: 'product' | 'order', sql: string, id: number) {
  try {
    const owner = await ownerOf(sql, id);
    if (owner !== null && owner !== t.storeId) {
      logTenantViolation(req, { reason: 'cross_store', targetType, targetId: id, targetStoreId: owner });
    }
  } catch (err) {
    req.log.warn({ err: (err as Error).message, targetType, id }, 'violation lookup failed');
  }
}

export const reportProductMiss = (req: Request, t: TenantCtx, id: number) =>
  report(req, t, 'product', SQL.PRODUCT_OWNER, id);
export const reportOrderMiss = (req: Request, t: TenantCtx, id: number) =>
  report(req, t, 'order', SQL.ORDER_OWNER, id);

/**
 * A shopper asked for an order number that is not theirs. The number names its store (S<store>-<seq>):
 * another store ⇒ cross_store, no query needed. Same store ⇒ look up its customer (store-scoped).
 */
export async function reportOrderNumberMiss(
  req: Request,
  t: TenantCtx,
  customerId: number,
  orderNumber: string,
) {
  const prefixStore = Number(orderNumber.slice(1, 4));
  if (prefixStore !== t.storeId) {
    logTenantViolation(req, {
      reason: 'cross_store',
      targetType: 'order',
      targetId: orderNumber,
      targetStoreId: prefixStore,
    });
    return;
  }
  try {
    const [rows] = await getPool().query<(RowDataPacket & { customer_id: number })[]>(
      SQL.ORDER_NUMBER_CUSTOMER_IN_STORE,
      [t.storeId, orderNumber],
    );
    const owner = rows[0]?.customer_id;
    if (owner !== undefined && owner !== customerId) {
      logTenantViolation(req, {
        reason: 'cross_customer',
        targetType: 'order',
        targetId: orderNumber,
        targetStoreId: t.storeId,
      });
    }
  } catch (err) {
    req.log.warn({ err: (err as Error).message, orderNumber }, 'violation lookup failed');
  }
}
