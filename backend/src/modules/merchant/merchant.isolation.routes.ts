import { Router } from 'express';
import { z } from 'zod';
import { ah } from '../../lib/asyncHandler.js';
import { notFound } from '../../lib/errors.js';
import { tenantOf } from '../../lib/tenant.js';
import { reportOrderMiss, reportProductMiss } from '../../lib/violations.js';
import { authenticate } from '../../middleware/auth.js';
import { requireRole, tenantScope } from '../../middleware/tenant.js';
import * as repo from './merchant.repo.js';

const IdParam = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
const PriceBody = z.object({
  price: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, 'price: up to 8 digits and 2 decimals'))
    .refine((p) => Number(p) > 0, 'price must be > 0'),
});

/**
 * Minimal merchant endpoints (own store only) used by the isolation proof; phase 6 extends them.
 * The store is never in the path: it is req.tenant, built from the token.
 */
export function merchantIsolationRouter(): Router {
  const r = Router();
  // Per route (not r.use) so req.route is known when a violation is logged.
  const guard = [authenticate, requireRole('merchant'), tenantScope()];

  r.get(
    '/products/:id',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const { id } = IdParam.parse(req.params);
      const product = await repo.productById(t, id);
      if (!product) {
        await reportProductMiss(req, t, id);
        throw notFound('Product');
      }
      res.json({ product });
    }),
  );

  r.patch(
    '/products/:id',
    ...guard,
    ah(async (req, res) => {
      const t = tenantOf(req);
      const { id } = IdParam.parse(req.params);
      const { price } = PriceBody.parse(req.body);
      if (!(await repo.setProductPrice(t, id, price))) {
        await reportProductMiss(req, t, id);
        throw notFound('Product');
      }
      res.json({ product: await repo.productById(t, id) });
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
      res.json({ order });
    }),
  );

  return r;
}
