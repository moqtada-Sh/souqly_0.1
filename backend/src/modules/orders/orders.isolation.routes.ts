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

/** Shopper order lookup (own orders in own store only); phase 4 adds the list and the items. */
export function ordersIsolationRouter(): Router {
  const r = Router();
  const guard = [authenticate, requireRole('customer'), tenantScope()];

  r.get(
    '/orders/:orderNumber',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const customerId = userOf(req).customerId;
      if (customerId === null) throw new AppError(403, 'TENANT_MISSING', 'Token carries no customer');
      const { orderNumber } = NumberParam.parse(req.params);
      const order = await repo.orderByNumber(t, customerId, orderNumber);
      if (!order) {
        await reportOrderNumberMiss(req, t, customerId, orderNumber);
        throw notFound('Order');
      }
      res.json({ order });
    }),
  );

  return r;
}
