// POST /api/events/product-view: a signed-in shopper opened a product page. Insert-only, answers 204.
// - role customer only (guests send nothing; merchant/admin tokens get 403)
// - store, tenant and customer from the token; the body holds only { productId } (strict: anything else is 400)
// - the product must be in the token's store and active, otherwise 404 (and the miss is logged like the cart)
// - rate limited per customer on top of the API-wide limit; the client also sends it once per product per session
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../config.js';
import { ah } from '../../lib/asyncHandler.js';
import { AppError, notFound } from '../../lib/errors.js';
import { tenantOf } from '../../lib/tenant.js';
import { reportProductMiss } from '../../lib/violations.js';
import { authenticate, userOf } from '../../middleware/auth.js';
import { requireRole, tenantScope } from '../../middleware/tenant.js';
import * as SQL from '../../sql/events.js';
import { checkProduct, deviceOf } from '../cart/cart.repo.js';
import { sessionId } from '../cart/cart.store.js';
import { fencedWrite } from '../../db/tx.js';

const Body = z
  .object({
    productId: z
      .number()
      .int()
      .positive()
      .max(2 ** 53),
  })
  .strict();

function viewLimiter() {
  return rateLimit({
    windowMs: config.PRODUCT_VIEW_RATE_WINDOW_MS,
    limit: config.PRODUCT_VIEW_RATE_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // after authenticate: one bucket per signed-in user (falls back to the IP if there is none)
    keyGenerator: (req) => {
      const id = req.user?.id;
      return id === undefined ? ipKeyGenerator(req.ip ?? 'unknown') : `user:${id}`;
    },
    handler: (req, res) => {
      res
        .status(429)
        .json({ error: { code: 'RATE_LIMITED', message: 'Too many requests', requestId: req.id } });
    },
  });
}

export function eventsRouter(): Router {
  const r = Router();
  r.post(
    '/product-view',
    authenticate,
    requireRole('customer'),
    tenantScope(),
    viewLimiter(),
    ah(async (req, res) => {
      const t = tenantOf(req);
      const user = userOf(req);
      const customerId = user.customerId;
      if (customerId === null) throw new AppError(403, 'TENANT_MISSING', 'Token carries no customer');
      const { productId } = Body.parse(req.body);
      const product = await checkProduct(t, customerId, productId);
      if (!product || !product.isActive) {
        if (!product) await reportProductMiss(req, t, productId);
        throw notFound('Product');
      }
      // the shopper's cart session (Redis) when there is one; if Redis is down the view is still recorded
      const sid = await sessionId(t, user.id).catch(() => randomBytes(16).toString('hex'));
      await fencedWrite(t, 'product_view', (q) =>
        q.query(SQL.INSERT_PRODUCT_VIEW, [
          t.tenantId,
          t.storeId,
          customerId,
          sid,
          productId,
          deviceOf(req.get('user-agent')),
          product.countryCode,
        ]),
      );
      res.status(204).end();
    }),
  );
  return r;
}
