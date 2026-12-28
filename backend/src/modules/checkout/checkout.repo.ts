import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { TenantCtx } from '../../lib/tenant.js';
import * as SQL from '../../sql/checkout.js';
import * as ORDERS from '../../sql/orders.js';
import { poolFor } from '../../db/shards.js';

// Statements of one round trip are joined with "; " and sent on the checkout connection
// (multipleStatements). mysql2 returns one result per statement, in order.

export interface IdemRow {
  user_id: number;
  request_hash: string;
  order_id: number;
}
export interface LockedProduct {
  id: number;
  title: string;
  price: string;
  stock_qty: number;
  is_active: number;
}

type Rows<T> = (T & RowDataPacket)[];
/** One result per statement of a multi-statement round trip (mysql2 types it as one union). */
type Multi = (RowDataPacket[] | ResultSetHeader)[];
async function multi(conn: PoolConnection, sql: string, params: unknown[]): Promise<Multi> {
  const [res] = await conn.query(sql, params);
  return res as unknown as Multi;
}

/** Round trip 2: idempotency record, store currency, and the cart's products locked in id order. */
export async function lookupAndLock(
  conn: PoolConnection,
  t: TenantCtx,
  idemKey: string,
  productIds: number[],
): Promise<{ idem: IdemRow | undefined; currency: string; locked: LockedProduct[] }> {
  const withLock = productIds.length > 0;
  const sql = [SQL.IDEMPOTENCY_LOOKUP, SQL.STORE_CURRENCY, ...(withLock ? [SQL.LOCK_PRODUCTS] : [])].join(
    '; ',
  );
  const params: unknown[] = [t.storeId, idemKey, t.storeId];
  if (withLock) params.push(productIds, t.storeId);
  const res = await multi(conn, sql, params);
  const [idem, store, locked] = res as [Rows<IdemRow>, Rows<{ currency: string }>, Rows<LockedProduct>?];
  return { idem: idem[0], currency: store[0]?.currency ?? 'USD', locked: locked ?? [] };
}

export interface OrderWrite {
  customerId: number;
  orderPrefix: string;
  status: 'paid' | 'pending';
  channel: 'web' | 'mobile' | 'api';
  currency: string;
  subtotal: string;
  shippingFee: string;
  discount: string;
  total: string;
  itemCount: number;
  shippingCity: string;
  shippingCountry: string;
  /** [{ p: productId, q: qty, u: unit price, t: line total }] */
  items: { p: number; q: number; u: string; t: string }[];
  sessionId: string;
  device: string;
  eventProperties: string;
}

/** Round trip 3: sequence, order, items, stock, event, and the new order's number. */
export async function writeOrder(
  conn: PoolConnection,
  t: TenantCtx,
  w: OrderWrite,
): Promise<{ id: number; orderNumber: string; createdAt: string; stockRowsChanged: number }> {
  const sql = [
    SQL.NEXT_ORDER_SEQ,
    SQL.INSERT_ORDER,
    SQL.REMEMBER_ORDER_ID,
    SQL.INSERT_ORDER_ITEMS,
    SQL.DECREMENT_STOCK,
    SQL.INSERT_ORDER_EVENT,
    SQL.NEW_ORDER,
  ].join('; ');
  const json = JSON.stringify(w.items);
  const params = [
    // NEXT_ORDER_SEQ
    t.storeId,
    // INSERT_ORDER
    t.tenantId,
    t.storeId,
    w.customerId,
    w.orderPrefix,
    w.status,
    w.channel,
    w.currency,
    w.subtotal,
    w.shippingFee,
    w.discount,
    w.total,
    w.itemCount,
    w.shippingCity,
    w.shippingCountry,
    // INSERT_ORDER_ITEMS
    t.tenantId,
    json,
    // DECREMENT_STOCK
    json,
    t.storeId,
    // INSERT_ORDER_EVENT
    t.tenantId,
    t.storeId,
    w.customerId,
    w.sessionId,
    w.device,
    w.shippingCountry,
    w.eventProperties,
    // NEW_ORDER
    t.storeId,
  ];
  const res = await multi(conn, sql, params);
  const stock = res[4] as ResultSetHeader;
  const order = (res[6] as Rows<{ id: number; order_number: string; created_at: string }>)[0];
  if (!order) throw new Error('checkout: the new order was not found in the same transaction');
  return {
    id: order.id,
    orderNumber: order.order_number,
    createdAt: order.created_at,
    stockRowsChanged: stock.affectedRows,
  };
}

export interface PaymentWrite {
  orderId: number;
  provider: string;
  status: 'captured' | 'authorized';
  amount: string;
  currency: string;
  providerRef: string;
}

/** Round trip 4: payment row and the idempotency record (1062 here = a concurrent twin committed first). */
export async function writePaymentAndKey(
  conn: PoolConnection,
  t: TenantCtx,
  p: PaymentWrite,
  idem: { key: string; userId: number; requestHash: string },
): Promise<void> {
  await conn.query([SQL.INSERT_PAYMENT, SQL.INSERT_IDEMPOTENCY].join('; '), [
    t.tenantId,
    p.orderId,
    p.provider,
    p.status,
    p.amount,
    p.currency,
    p.providerRef,
    t.storeId,
    idem.key,
    idem.userId,
    idem.requestHash,
    p.orderId,
  ]);
}

/** Outside the transaction (main pool): the stored key, for replays. */
export async function findKey(t: TenantCtx, idemKey: string): Promise<IdemRow | undefined> {
  const [rows] = await poolFor(t).query<Rows<IdemRow>>(SQL.IDEMPOTENCY_LOOKUP, [t.storeId, idemKey]);
  return rows[0];
}

/** A committed order as the checkout response shows it (replay path). */
export async function readOrder(t: TenantCtx, orderId: number) {
  const pool = poolFor(t);
  const [[orders], [items], [payments]] = await Promise.all([
    pool.query<RowDataPacket[]>(SQL.ORDER_BY_ID, [t.storeId, orderId]),
    pool.query<RowDataPacket[]>(ORDERS.ORDER_ITEMS, [orderId, t.storeId]),
    pool.query<RowDataPacket[]>(ORDERS.ORDER_PAYMENT, [orderId, t.storeId]),
  ]);
  return { order: orders[0], items, payments };
}
