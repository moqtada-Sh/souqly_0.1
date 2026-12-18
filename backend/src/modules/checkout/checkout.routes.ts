import { Router } from 'express';
import { z } from 'zod';
import { ah } from '../../lib/asyncHandler.js';
import { AppError } from '../../lib/errors.js';
import { tenantOf } from '../../lib/tenant.js';
import { authenticate, userOf } from '../../middleware/auth.js';
import { requireRole, tenantScope } from '../../middleware/tenant.js';
import { deviceOf } from '../cart/cart.repo.js';
import * as cart from '../cart/cart.store.js';
import { checkout } from './checkout.service.js';

const IdemKey = z
  .string({ message: 'Idempotency-Key header is required' })
  .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Idempotency-Key: 8-64 characters of A-Z a-z 0-9 _ -');

const Body = z.object({
  shipping: z.object({
    city: z.string().trim().min(1).max(80),
    country: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/, 'ISO country code, e.g. PS')
      .transform((c) => c.toUpperCase()),
  }),
  payment: z.object({
    provider: z.enum(['card', 'paypal', 'wallet', 'cod', 'bank_transfer']),
    simulate: z.literal('decline').optional(),
  }),
});

/** POST /api/checkout: the cart (Redis) becomes an order in one transaction (checkout.service.ts). */
export function checkoutRouter(): Router {
  const r = Router();
  r.post(
    '/',
    authenticate,
    requireRole('customer'),
    tenantScope(),
    ah(async (req, res) => {
      const idemKey = IdemKey.parse(req.get('idempotency-key'));
      const request = Body.parse(req.body);
      const t = tenantOf(req);
      const u = userOf(req);
      if (u.customerId === null) throw new AppError(403, 'TENANT_MISSING', 'Token carries no customer');
      const [lines, sessionId] = await Promise.all([cart.readCart(t, u.id), cart.sessionId(t, u.id)]);

      const result = await checkout({
        t,
        userId: u.id,
        customerId: u.customerId,
        idemKey,
        request,
        lines,
        device: deviceOf(req.get('user-agent')),
        sessionId,
        log: req.log,
      });

      if (!result.replayed) {
        // The order is committed; a cart that fails to clear is only a nuisance, never a second order
        // (a retry with the same key replays).
        await cart.clearCart(t, u.id).catch((err: unknown) => {
          req.log.warn({ err: (err as Error).message }, 'cart not cleared after checkout');
        });
      }
      res.setHeader('Idempotent-Replayed', String(result.replayed));
      res.status(result.replayed ? 200 : 201).json({
        order: result.order,
        items: result.items,
        payments: result.payments,
      });
    }),
  );
  return r;
}
