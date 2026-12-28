import type { RowDataPacket } from 'mysql2/promise';
import type { TenantCtx } from '../../lib/tenant.js';
import * as SQL from '../../sql/cart.js';
import { poolFor } from '../../db/shards.js';
import { fencedWrite } from '../../db/tx.js';

export interface CartProductRow extends RowDataPacket {
  id: number;
  sku: string;
  title: string;
  price: string;
  stock_qty: number;
  is_active: number;
}

export type Device = 'desktop' | 'mobile' | 'tablet' | 'app';

/** The product in the token's store (undefined if not) and the customer's country, one round trip. */
export async function checkProduct(
  t: TenantCtx,
  customerId: number,
  productId: number,
): Promise<{ isActive: boolean; countryCode: string } | undefined> {
  const [rows] = await poolFor(t).query<(RowDataPacket & { is_active: number; country_code: string })[]>(
    SQL.CART_PRODUCT_CHECK,
    [customerId, t.storeId, t.storeId, productId],
  );
  const r = rows[0];
  return r ? { isActive: r.is_active === 1, countryCode: r.country_code } : undefined;
}

export async function cartProducts(t: TenantCtx, ids: number[]): Promise<CartProductRow[]> {
  if (ids.length === 0) return [];
  const [rows] = await poolFor(t).query<CartProductRow[]>(SQL.CART_PRODUCTS, [t.storeId, ids]);
  return rows;
}

export interface CartEvent {
  customerId: number;
  sessionId: string;
  type: 'add_to_cart' | 'remove_from_cart';
  productId: number;
  device: Device;
  countryCode: string;
  qty: number;
}

export async function insertCartEvent(t: TenantCtx, e: CartEvent): Promise<void> {
  await fencedWrite(t, 'cart_event', (q) =>
    q.query(SQL.INSERT_CART_EVENT, [
      t.tenantId,
      t.storeId,
      e.customerId,
      e.sessionId,
      e.type,
      e.productId,
      e.device,
      e.countryCode,
      JSON.stringify({ qty: e.qty }),
    ]),
  );
}

/** Coarse device class from the User-Agent, for the events table (analytics only). */
export function deviceOf(userAgent: string | undefined): Device {
  const ua = userAgent ?? '';
  if (/iPad|Tablet/i.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone/i.test(ua)) return 'mobile';
  return 'desktop';
}
