import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { withTransaction } from '../../db/tx.js';
import { AppError } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { TenantCtx } from '../../lib/tenant.js';
import { LOCK_PRODUCTS } from '../../sql/checkout.js';
import * as SQL from '../../sql/merchant.js';
import * as ORDERS from '../../sql/orders.js';
import { poolFor } from '../../db/shards.js';
import { fencedWrite } from '../../db/tx.js';

export interface ProductRow extends RowDataPacket {
  id: number;
  sku: string;
  title: string;
  category: string;
  price: string;
  stock_qty: number;
  is_active: number;
  created_at: string;
}
export interface MerchantOrderRow extends RowDataPacket {
  id: number;
  order_number: string;
  customer_id: number;
  status: OrderStatus;
  channel: string;
  currency: string;
  subtotal: string;
  shipping_fee: string;
  discount: string;
  total: string;
  item_count: number;
  created_at: string;
  updated_at: string;
}
export const LIST_SIZE = 50;

// ---------------- products ----------------
export async function productById(t: TenantCtx, id: number): Promise<ProductRow | undefined> {
  const [rows] = await poolFor(t).query<ProductRow[]>(SQL.MERCHANT_PRODUCT_BY_ID, [id, t.storeId]);
  return rows[0];
}

export async function listProducts(
  t: TenantCtx,
  q: { cursor?: number; search?: string; low?: boolean },
): Promise<RowDataPacket[]> {
  const pool = poolFor(t);
  if (q.low) return (await pool.query<RowDataPacket[]>(SQL.DASH_LOW_STOCK, [t.storeId]))[0];
  if (q.search) {
    const like = `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return (await pool.query<RowDataPacket[]>(SQL.MERCHANT_PRODUCTS_SEARCH, [t.storeId, like, like]))[0];
  }
  const [rows] =
    q.cursor === undefined
      ? await pool.query<RowDataPacket[]>(SQL.MERCHANT_PRODUCTS, [t.storeId])
      : await pool.query<RowDataPacket[]>(SQL.MERCHANT_PRODUCTS_AFTER, [t.storeId, q.cursor]);
  return rows;
}

export interface NewProduct {
  sku: string;
  title: string;
  category: string;
  price: string;
  stockQty: number;
  isActive: boolean;
}

export async function createProduct(t: TenantCtx, p: NewProduct): Promise<number> {
  const [r] = await fencedWrite(t, 'product_create', (q) =>
    q.query<ResultSetHeader>(SQL.MERCHANT_INSERT_PRODUCT, [
      t.tenantId,
      t.storeId,
      p.sku,
      p.title,
      p.category,
      p.price,
      p.stockQty,
      p.isActive ? 1 : 0,
    ]),
  );
  return r.insertId;
}

export interface ProductPatch {
  title?: string;
  category?: string;
  price?: string;
  isActive?: boolean;
}

/** true when the product belongs to the store. */
export async function updateProduct(t: TenantCtx, id: number, p: ProductPatch): Promise<boolean> {
  const [r] = await fencedWrite(t, 'product_update', (q) =>
    q.query<ResultSetHeader>(SQL.MERCHANT_UPDATE_PRODUCT, [
      p.title ?? null,
      p.category ?? null,
      p.price ?? null,
      p.isActive === undefined ? null : p.isActive ? 1 : 0,
      id,
      t.storeId,
    ]),
  );
  return r.affectedRows === 1;
}

/** One atomic statement. false = not this store's product, or the change would make stock negative. */
export async function adjustStock(t: TenantCtx, id: number, delta: number): Promise<boolean> {
  const [r] = await fencedWrite(t, 'stock_adjust', (q) =>
    q.query<ResultSetHeader>(SQL.MERCHANT_ADJUST_STOCK, [delta, id, t.storeId, delta]),
  );
  return r.affectedRows === 1;
}

// ---------------- orders ----------------
export async function orderById(t: TenantCtx, id: number): Promise<MerchantOrderRow | undefined> {
  const [rows] = await poolFor(t).query<MerchantOrderRow[]>(SQL.MERCHANT_ORDER_BY_ID, [id, t.storeId]);
  return rows[0];
}

export async function orderLines(t: TenantCtx, id: number) {
  const pool = poolFor(t);
  const [[items], [payments]] = await Promise.all([
    pool.query<RowDataPacket[]>(ORDERS.ORDER_ITEMS, [id, t.storeId]),
    pool.query<RowDataPacket[]>(ORDERS.ORDER_PAYMENT, [id, t.storeId]),
  ]);
  return { items, payments };
}

export async function listOrders(
  t: TenantCtx,
  q: { status?: OrderStatus; cursor?: number },
): Promise<RowDataPacket[]> {
  const pool = poolFor(t);
  const s = t.storeId;
  let sql: string;
  let args: unknown[];
  if (q.status) {
    [sql, args] =
      q.cursor === undefined
        ? [SQL.MERCHANT_ORDERS_BY_STATUS, [s, q.status]]
        : [SQL.MERCHANT_ORDERS_BY_STATUS_AFTER, [s, q.status, s, q.cursor]];
  } else {
    [sql, args] =
      q.cursor === undefined ? [SQL.MERCHANT_ORDERS, [s]] : [SQL.MERCHANT_ORDERS_AFTER, [s, s, q.cursor]];
  }
  return (await pool.query<RowDataPacket[]>(sql, args))[0];
}

// ---------------- order status (one transaction) ----------------
export const ORDER_STATUSES = [
  'pending',
  'paid',
  'fulfilled',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Allowed transitions (docs/transactions.md §4). Terminal: cancelled, refunded. */
export const TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  pending: ['paid', 'cancelled'],
  paid: ['fulfilled', 'cancelled', 'refunded'],
  fulfilled: ['shipped', 'refunded'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
};
const RESTOCKS: ReadonlySet<OrderStatus> = new Set(['cancelled', 'refunded']);

type Multi = (RowDataPacket[] | ResultSetHeader)[];
async function multi(conn: PoolConnection, sql: string, params: unknown[]): Promise<Multi> {
  const [res] = await conn.query(sql, params);
  return res as unknown as Multi;
}

/**
 * Change an order's status. Lock order: the order row (FOR UPDATE), then, for cancel/refund, its products in
 * ascending id (as checkout does). Checkout never locks an existing order, so the two cannot deadlock.
 * Cancel/refund: status + stock back per line + payments refunded, all in one transaction. The status check
 * under the order lock makes a second cancel/refund impossible, so stock comes back exactly once.
 * Returns undefined when the order is not in this store.
 */
export async function changeOrderStatus(
  t: TenantCtx,
  orderId: number,
  to: OrderStatus,
  log: Logger,
): Promise<{ from: OrderStatus; to: OrderStatus; restocked: number } | undefined> {
  return withTransaction(
    async (conn) => {
      // round trip 2: the order (locked) and its lines
      const res = await multi(conn, [SQL.LOCK_ORDER, SQL.ORDER_LINES].join('; '), [
        orderId,
        t.storeId,
        orderId,
        t.storeId,
      ]);
      const order = (res[0] as (RowDataPacket & { status: OrderStatus })[])[0];
      if (!order) return undefined;
      const from = order.status;
      if (!TRANSITIONS[from].includes(to)) {
        throw new AppError(409, 'INVALID_TRANSITION', `An order cannot go from ${from} to ${to}`, {
          from,
          to,
          allowed: TRANSITIONS[from],
        });
      }
      if (!RESTOCKS.has(to)) {
        await conn.query(SQL.SET_ORDER_STATUS, [to, orderId, t.storeId]);
        return { from, to, restocked: 0 };
      }
      // Same product on two lines → one entry.
      const qty = new Map<number, number>();
      for (const l of res[1] as (RowDataPacket & { product_id: number; quantity: number })[]) {
        qty.set(l.product_id, (qty.get(l.product_id) ?? 0) + l.quantity);
      }
      const ids = [...qty.keys()].sort((a, b) => a - b);
      const restock = JSON.stringify(ids.map((p) => ({ p, q: qty.get(p) })));
      // round trip 3: products locked in id order, then status, stock, payments
      const sql = [
        ...(ids.length ? [LOCK_PRODUCTS] : []),
        SQL.SET_ORDER_STATUS,
        ...(ids.length ? [SQL.RESTOCK] : []),
        SQL.REFUND_PAYMENTS,
      ].join('; ');
      const params: unknown[] = [
        ...(ids.length ? [ids, t.storeId] : []),
        to,
        orderId,
        t.storeId,
        ...(ids.length ? [restock, t.storeId] : []),
        orderId,
        t.storeId,
      ];
      await multi(conn, sql, params);
      log.info({ event: 'order_restocked', orderId, from, to, products: ids.length }, 'order status changed');
      return { from, to, restocked: ids.length };
    },
    { label: `order_${to}`, batch: true, log, storeId: t.storeId },
  );
}

// ---------------- dashboard ----------------
async function timed<T>(fn: () => Promise<T>): Promise<{ data: T; ms: number }> {
  const t0 = performance.now();
  const data = await fn();
  return { data, ms: Math.round((performance.now() - t0) * 10) / 10 };
}
const rowsOf = async (t: TenantCtx, sql: string, args: unknown[]) =>
  (await poolFor(t).query<RowDataPacket[]>(sql, args))[0];

/** The store's newest order time, or null for a store without orders. */
export async function storeAnchor(t: TenantCtx): Promise<string | null> {
  const rows = await rowsOf(t, SQL.STORE_ANCHOR, [t.storeId]);
  return (rows[0]?.created_at as string | undefined) ?? null;
}

/** The six fast blocks in parallel, each with its own time (the funnel has its own endpoint). */
export async function dashboard(t: TenantCtx, since: string) {
  const s = t.storeId;
  const [kpis, activeCustomers, dailySales, topProducts, paymentMix, lowStock] = await Promise.all([
    timed(async () => (await rowsOf(t, SQL.DASH_KPIS, [s, since]))[0]),
    timed(async () => (await rowsOf(t, SQL.DASH_ACTIVE_CUSTOMERS, [s, since]))[0]),
    timed(() => rowsOf(t, SQL.DASH_DAILY_SALES, [s, since])),
    timed(() => rowsOf(t, SQL.DASH_TOP_PRODUCTS, [s, since])),
    timed(() => rowsOf(t, SQL.DASH_PAYMENT_MIX, [s, since])),
    timed(() => rowsOf(t, SQL.DASH_LOW_STOCK, [s])),
  ]);
  return { kpis, activeCustomers, dailySales, topProducts, paymentMix, lowStock };
}

export const funnel = (t: TenantCtx, since: string) =>
  timed(() => rowsOf(t, SQL.DASH_FUNNEL, [t.storeId, since]));

// ---------------- customers ----------------
export async function listCustomers(t: TenantCtx, cursor?: number): Promise<RowDataPacket[]> {
  return cursor === undefined
    ? rowsOf(t, SQL.MERCHANT_CUSTOMERS, [t.storeId])
    : rowsOf(t, SQL.MERCHANT_CUSTOMERS_AFTER, [t.storeId, t.storeId, cursor]);
}
