import { Router } from 'express';
import { z } from 'zod';
import { ah } from '../../lib/asyncHandler.js';
import { AppError, notFound } from '../../lib/errors.js';
import { tenantOf } from '../../lib/tenant.js';
import { reportOrderNumberMiss } from '../../lib/violations.js';
import { authenticate, userOf } from '../../middleware/auth.js';
import { requireRole, tenantScope } from '../../middleware/tenant.js';
import * as repo from './orders.repo.js';

const NumberParam = z.object({
  orderNumber: z.string().regex(/^S\d{3}-\d{8}$/, 'order number like S001-00000001'),
});
const ListQuery = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,10}$/, 'cursor from a previous response')
    .transform(Number)
    .optional(),
});

/** Shopper endpoints under /api/me: the token's customer, in the token's store, only. */
export function ordersRouter(): Router {
  const r = Router();
  const guard = [authenticate, requireRole('customer'), tenantScope()];

  const customerOf = (req: Parameters<typeof userOf>[0]): number => {
    const id = userOf(req).customerId;
    if (id === null) throw new AppError(403, 'TENANT_MISSING', 'Token carries no customer');
    return id;
  };

  r.get(
    '/orders',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const { cursor } = ListQuery.parse(req.query);
      const orders = await repo.orderHistory(t, customerOf(req), cursor);
      const last = orders[orders.length - 1];
      res.json({
        orders,
        nextCursor: orders.length === repo.HISTORY_PAGE_SIZE && last ? String(last.id) : null,
      });
    }),
  );

  r.get(
    '/orders/:orderNumber',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const customerId = customerOf(req);
      const { orderNumber } = NumberParam.parse(req.params);
      const order = await repo.orderByNumber(t, customerId, orderNumber);
      if (!order) {
        await reportOrderNumberMiss(req, t, customerId, orderNumber);
        throw notFound('Order');
      }
      const { items, payments } = await repo.orderLines(t, order.id);
      res.json({ order: { ...order, order_number: orderNumber }, items, payments });
    }),
  );

  // Slow until T02 (events has no secondary index): the MAX_EXECUTION_TIME hint turns a runaway scan into 503.
  r.get(
    '/recently-viewed',
    ...guard,
    ah(async (req, res) => {
      res.json({ products: await repo.recentlyViewed(tenantOf(req), customerOf(req)) });
    }),
  );

  return r;
}
