import { Router, type Request } from 'express';
import { z } from 'zod';
import { ah } from '../../lib/asyncHandler.js';
import { windowStart } from '../../lib/dates.js';
import { AppError, MYSQL, isMysqlError, notFound } from '../../lib/errors.js';
import { tenantOf } from '../../lib/tenant.js';
import { reportOrderMiss, reportProductMiss } from '../../lib/violations.js';
import { authenticate } from '../../middleware/auth.js';
import { requireRole, tenantScope } from '../../middleware/tenant.js';
import * as repo from './merchant.repo.js';
import { reindexAfterResponse } from '../../search/writeThrough.js';

const IdParam = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
const Cursor = z
  .string()
  .regex(/^\d{1,19}$/, 'cursor from a previous response')
  .transform(Number);
const Money = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, 'price: up to 8 digits and 2 decimals'))
  .refine((p) => Number(p) > 0, 'price must be > 0');
const Text = (max: number) => z.string().trim().min(1).max(max);

const ProductCreate = z.object({
  sku: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{1,40}$/, 'sku: 1-40 of A-Z a-z 0-9 . _ -'),
  title: Text(200),
  category: Text(60),
  price: Money,
  stock_qty: z.number().int().min(0).max(1_000_000).default(0),
  is_active: z.boolean().default(true),
});
const ProductPatch = z
  .object({
    title: Text(200).optional(),
    category: Text(60).optional(),
    price: Money.optional(),
    is_active: z.boolean().optional(),
  })
  .refine((p) => Object.values(p).some((v) => v !== undefined), 'nothing to change');
const StockBody = z.object({
  delta: z
    .number()
    .int()
    .min(-1_000_000)
    .max(1_000_000)
    .refine((d) => d !== 0, 'delta must not be 0'),
});
const ProductList = z.object({
  cursor: Cursor.optional(),
  q: z.string().trim().min(1).max(64).optional(),
  low: z.enum(['1', 'true']).optional(),
});
const OrderList = z.object({ status: z.enum(repo.ORDER_STATUSES).optional(), cursor: Cursor.optional() });
const StatusBody = z.object({ status: z.enum(repo.ORDER_STATUSES) });

const nextCursor = (rows: readonly object[], size: number) =>
  rows.length === size ? String((rows[rows.length - 1] as { id?: unknown }).id) : null;

/** 404 for another store's product, logged as a tenant violation. */
async function productMissing(req: Request, id: number): Promise<never> {
  await reportProductMiss(req, tenantOf(req), id);
  throw notFound('Product');
}

/**
 * Merchant endpoints under /api/merchant (own store only). The store is never in the path, query or body:
 * it is req.tenant, built from the token.
 */
export function merchantRouter(): Router {
  const r = Router();
  // Per route (not r.use) so req.route is known when a violation is logged.
  const guard = [authenticate, requireRole('merchant'), tenantScope()];

  // ---------------- products ----------------
  r.get(
    '/products',
    ...guard,
    ah(async (req, res) => {
      const q = ProductList.parse(req.query);
      const products = await repo.listProducts(tenantOf(req), {
        ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
        ...(q.q ? { search: q.q } : {}),
        low: q.low !== undefined,
      });
      const paged = !q.q && !q.low;
      res.json({ products, nextCursor: paged ? nextCursor(products, repo.LIST_SIZE) : null });
    }),
  );

  r.post(
    '/products',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const b = ProductCreate.parse(req.body);
      let id: number;
      try {
        id = await repo.createProduct(t, {
          sku: b.sku,
          title: b.title,
          category: b.category,
          price: b.price,
          stockQty: b.stock_qty,
          isActive: b.is_active,
        });
      } catch (err) {
        if (isMysqlError(err) && err.errno === MYSQL.DUP_ENTRY) {
          throw new AppError(409, 'SKU_TAKEN', 'A product with this SKU already exists in your store');
        }
        throw err;
      }
      reindexAfterResponse(res, t.storeId, id); // X3 write-through, after the answer
      res.status(201).json({ product: await repo.productById(t, id) });
    }),
  );

  r.get(
    '/products/:id',
    ...guard,
    ah(async (req, res) => {
      const { id } = IdParam.parse(req.params);
      const product = await repo.productById(tenantOf(req), id);
      if (!product) await productMissing(req, id);
      res.json({ product });
    }),
  );

  r.patch(
    '/products/:id',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const { id } = IdParam.parse(req.params);
      const b = ProductPatch.parse(req.body);
      const ok = await repo.updateProduct(t, id, {
        ...(b.title !== undefined ? { title: b.title } : {}),
        ...(b.category !== undefined ? { category: b.category } : {}),
        ...(b.price !== undefined ? { price: b.price } : {}),
        ...(b.is_active !== undefined ? { isActive: b.is_active } : {}),
      });
      if (!ok) await productMissing(req, id);
      reindexAfterResponse(res, t.storeId, id); // X3 write-through, after the answer
      res.json({ product: await repo.productById(t, id) });
    }),
  );

  r.patch(
    '/products/:id/stock',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const { id } = IdParam.parse(req.params);
      const { delta } = StockBody.parse(req.body);
      if (!(await repo.adjustStock(t, id, delta))) {
        // Not changed: another store's product (404), or stock would go below zero (409).
        const p = await repo.productById(t, id);
        if (!p) await productMissing(req, id);
        throw new AppError(409, 'STOCK_NEGATIVE', 'Stock cannot go below zero', {
          stock_qty: p?.stock_qty,
          delta,
        });
      }
      res.json({ product: await repo.productById(t, id) });
    }),
  );

  // ---------------- orders ----------------
  r.get(
    '/orders',
    ...guard,
    ah(async (req, res) => {
      const q = OrderList.parse(req.query);
      const orders = await repo.listOrders(tenantOf(req), {
        ...(q.status ? { status: q.status } : {}),
        ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
      });
      res.json({ orders, nextCursor: nextCursor(orders, repo.LIST_SIZE) });
    }),
  );

  r.get(
    '/orders/:id',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const { id } = IdParam.parse(req.params);
      const order = await repo.orderById(t, id);
      if (!order) {
        await reportOrderMiss(req, t, id);
        throw notFound('Order');
      }
      const { items, payments } = await repo.orderLines(t, id);
      res.json({ order, items, payments, allowed: repo.TRANSITIONS[order.status] });
    }),
  );

  r.patch(
    '/orders/:id/status',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const { id } = IdParam.parse(req.params);
      const { status } = StatusBody.parse(req.body);
      const change = await repo.changeOrderStatus(t, id, status, req.log);
      if (!change) {
        await reportOrderMiss(req, t, id);
        throw notFound('Order');
      }
      const order = await repo.orderById(t, id);
      res.json({ change, order, allowed: order ? repo.TRANSITIONS[order.status] : [] });
    }),
  );

  // ---------------- dashboard ----------------
  // "Last 30 days" = 30 whole UTC days ending with the day of the store's newest order (the dataset ends in
  // Sept 2026; the demo store is live). Every block uses the same `since`, so the KPIs and the chart agree.
  r.get(
    '/dashboard',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const t0 = performance.now();
      const asOf = await repo.storeAnchor(t);
      if (!asOf) {
        res.json({ asOf: null, since: null, blocks: null, totalMs: 0 });
        return;
      }
      const since = windowStart(asOf, 30);
      const blocks = await repo.dashboard(t, since);
      res.json({ asOf, since, blocks, totalMs: Math.round((performance.now() - t0) * 10) / 10 });
    }),
  );

  // Separate: events has only its PK, so this is a ~20 s full scan until T02. Load it after the dashboard.
  r.get(
    '/dashboard/funnel',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const asOf = await repo.storeAnchor(t);
      if (!asOf) {
        res.json({ asOf: null, since: null, funnel: [], ms: 0 });
        return;
      }
      const since = windowStart(asOf, 7);
      const { data, ms } = await repo.funnel(t, since);
      res.json({ asOf, since, funnel: data, ms });
    }),
  );

  // ---------------- customers ----------------
  r.get(
    '/customers',
    ...guard,
    ah(async (req, res) => {
      const { cursor } = z.object({ cursor: Cursor.optional() }).parse(req.query);
      const customers = await repo.listCustomers(tenantOf(req), cursor);
      res.json({ customers, nextCursor: nextCursor(customers, repo.LIST_SIZE) });
    }),
  );

  return r;
}
