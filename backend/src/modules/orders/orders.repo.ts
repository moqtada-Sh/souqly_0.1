import type { RowDataPacket } from 'mysql2/promise';
import type { TenantCtx } from '../../lib/tenant.js';
import * as SQL from '../../sql/orders.js';
import { poolFor } from '../../db/shards.js';

export interface OrderSummaryRow extends RowDataPacket {
  id: number;
  store_id: number;
  status: string;
  subtotal: string;
  shipping_fee: string;
  discount: string;
  total: string;
  created_at: string;
}

export async function orderByNumber(
  t: TenantCtx,
  customerId: number,
  orderNumber: string,
): Promise<OrderSummaryRow | undefined> {
  const [rows] = await poolFor(t).query<OrderSummaryRow[]>(SQL.ORDER_BY_NUMBER, [
    t.storeId,
    customerId,
    orderNumber,
  ]);
  return rows[0];
}

export const HISTORY_PAGE_SIZE = 20;

export interface OrderListRow extends RowDataPacket {
  id: number;
  order_number: string;
  status: string;
  total: string;
  created_at: string;
}

/** T01 order_history (first page) or its keyset continuation after order `cursor` (same customer). */
export async function orderHistory(
  t: TenantCtx,
  customerId: number,
  cursor?: number,
): Promise<OrderListRow[]> {
  const [rows] =
    cursor === undefined
      ? await poolFor(t).query<OrderListRow[]>(SQL.ORDER_HISTORY, [t.storeId, customerId])
      : await poolFor(t).query<OrderListRow[]>(SQL.ORDER_HISTORY_AFTER, [
          t.storeId,
          customerId,
          t.storeId,
          customerId,
          cursor,
        ]);
  return rows;
}

/** Items and payments of an order already found in the tenant's store (both re-check the store). */
export async function orderLines(
  t: TenantCtx,
  orderId: number,
): Promise<{ items: RowDataPacket[]; payments: RowDataPacket[] }> {
  const pool = poolFor(t);
  const [[items], [payments]] = await Promise.all([
    pool.query<RowDataPacket[]>(SQL.ORDER_ITEMS, [orderId, t.storeId]),
    pool.query<RowDataPacket[]>(SQL.ORDER_PAYMENT, [orderId, t.storeId]),
  ]);
  return { items, payments };
}

export interface ViewedProduct {
  product_id: number;
  last_seen: string;
  title: string;
  price: string;
}

/** T01 recently_viewed (+ titles from the same store; deactivated products are left out). */
export async function recentlyViewed(t: TenantCtx, customerId: number): Promise<ViewedProduct[]> {
  const pool = poolFor(t);
  const [views] = await pool.query<(RowDataPacket & { product_id: number; last_seen: string })[]>(
    SQL.RECENTLY_VIEWED,
    [t.storeId, customerId],
  );
  if (views.length === 0) return [];
  const [products] = await pool.query<
    (RowDataPacket & { id: number; title: string; price: string; is_active: number })[]
  >(SQL.PRODUCTS_BY_IDS, [t.storeId, views.map((v) => v.product_id)]);
  const byId = new Map(products.filter((p) => p.is_active === 1).map((p) => [p.id, p]));
  return views.flatMap((v) => {
    const p = byId.get(v.product_id);
    return p ? [{ product_id: v.product_id, last_seen: v.last_seen, title: p.title, price: p.price }] : [];
  });
}
