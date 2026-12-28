import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../../config.js';
import { ah } from '../../lib/asyncHandler.js';
import { AppError, notFound } from '../../lib/errors.js';
import { fromCents, toCents } from '../../lib/money.js';
import { tenantOf, type TenantCtx } from '../../lib/tenant.js';
import { reportProductMiss } from '../../lib/violations.js';
import { authenticate, userOf } from '../../middleware/auth.js';
import { requireRole, tenantScope } from '../../middleware/tenant.js';
import * as repo from './cart.repo.js';
import * as cart from './cart.store.js';

export const MAX_QTY = 99;

const ProductId = z.coerce
  .number()
  .int()
  .positive()
  .max(2 ** 53);
const AddBody = z.object({ productId: ProductId, qty: z.number().int().min(1).max(MAX_QTY).default(1) });
const SetBody = z.object({ qty: z.number().int().min(0).max(MAX_QTY) });

export type LineProblem = 'unavailable' | 'inactive' | 'out_of_stock' | 'insufficient_stock' | null;

export interface CartView {
  lines: {
    productId: number;
    qty: number;
    sku: string | null;
    title: string | null;
    price: string | null;
    stockQty: number | null;
    lineTotal: string | null;
    problem: LineProblem;
  }[];
  itemCount: number;
  /** Estimate at today's prices; checkout re-reads prices and stock under lock. */
  subtotal: string;
  canCheckout: boolean;
}

/** The Redis lines joined with the products' current facts (one statement). */
export async function cartView(t: TenantCtx, userId: number): Promise<CartView> {
  const lines = await cart.readCart(t, userId);
  const products = new Map((await repo.cartProducts(t, [...lines.keys()])).map((p) => [p.id, p]));
  let subtotal = 0;
  let itemCount = 0;
  const out: CartView['lines'] = [];
  for (const [productId, qty] of [...lines].sort((a, b) => a[0] - b[0])) {
    const p = products.get(productId);
    let problem: LineProblem = null;
    if (!p) problem = 'unavailable';
    else if (p.is_active !== 1) problem = 'inactive';
    else if (p.stock_qty <= 0) problem = 'out_of_stock';
    else if (p.stock_qty < qty) problem = 'insufficient_stock';
    const line = p ? toCents(p.price) * qty : 0;
    if (!problem) subtotal += line;
    itemCount += qty;
    out.push({
      productId,
      qty,
      sku: p?.sku ?? null,
      title: p?.title ?? null,
      price: p?.price ?? null,
      stockQty: p?.stock_qty ?? null,
      lineTotal: p ? fromCents(line) : null,
      problem,
    });
  }
  return {
    lines: out,
    itemCount,
    subtotal: fromCents(subtotal),
    canCheckout: out.length > 0 && out.every((l) => l.problem === null),
  };
}

function shopper(req: Request): { t: TenantCtx; userId: number; customerId: number } {
  const u = userOf(req);
  if (u.customerId === null) throw new AppError(403, 'TENANT_MISSING', 'Token carries no customer');
  return { t: tenantOf(req), userId: u.id, customerId: u.customerId };
}

/** Cart under /api/cart: the token's customer in the token's store. Price and stock are checked at checkout. */
export function cartRouter(): Router {
  const r = Router();
  const guard = [authenticate, requireRole('customer'), tenantScope()];

  /** Shared by add / set / remove: write Redis, log the event, answer with the new cart. */
  async function change(req: Request, productId: number, nextQty: (current: number) => number) {
    const { t, userId, customerId } = shopper(req);
    const [product, lines] = await Promise.all([
      repo.checkProduct(t, customerId, productId),
      cart.readCart(t, userId),
    ]);
    const current = lines.get(productId) ?? 0;
    // A product of another store is "not found" (404) and logged; removing a line is always allowed.
    if (!product && current === 0) {
      await reportProductMiss(req, t, productId);
      throw notFound('Product');
    }
    const qty = nextQty(current);
    if (qty > MAX_QTY) {
      throw new AppError(409, 'QTY_LIMIT', `At most ${MAX_QTY} of one product per order`, {
        productId,
        current,
      });
    }
    if (qty > current && current === 0 && lines.size >= config.CART_MAX_LINES) {
      throw new AppError(409, 'CART_FULL', `At most ${config.CART_MAX_LINES} different products per cart`);
    }
    if (qty > current && product && !product.isActive) {
      throw new AppError(409, 'PRODUCT_UNAVAILABLE', 'This product is not available', { productId });
    }
    const sid = await cart.setLine(t, userId, productId, qty);
    // The event row and the new cart view are independent: one round trip of wall time, not two.
    const [, view] = await Promise.all([
      qty !== current && product
        ? repo
            .insertCartEvent(t, {
              customerId,
              sessionId: sid,
              type: qty > current ? 'add_to_cart' : 'remove_from_cart',
              productId,
              device: repo.deviceOf(req.get('user-agent')),
              countryCode: product.countryCode,
              qty: Math.abs(qty - current),
            })
            .catch((err: unknown) => {
              // X1: the cart already changed in Redis; failing now would make a retried add count twice. During a
              // store move (~0.2 s write freeze) the analytics row is dropped instead and logged (docs/sharding.md §10).
              if (err instanceof AppError && (err.code === 'STORE_MIGRATING' || err.code === 'STORE_MOVED')) {
                req.log.warn({ code: err.code, productId }, 'cart event dropped during a store move');
                return undefined;
              }
              throw err;
            })
        : undefined,
      cartView(t, userId),
    ]);
    return view;
  }

  r.get(
    '/',
    ...guard,
    ah(async (req, res) => {
      const { t, userId } = shopper(req);
      res.json({ cart: await cartView(t, userId) });
    }),
  );

  // Adds qty to the line (creates it if needed).
  r.post(
    '/items',
    ...guard,
    ah(async (req, res) => {
      const { productId, qty } = AddBody.parse(req.body);
      res.status(201).json({ cart: await change(req, productId, (cur) => cur + qty) });
    }),
  );

  // Sets the line's qty; 0 removes it.
  r.patch(
    '/items/:productId',
    ...guard,
    ah(async (req, res) => {
      const productId = ProductId.parse(req.params.productId);
      const { qty } = SetBody.parse(req.body);
      res.json({ cart: await change(req, productId, () => qty) });
    }),
  );

  r.delete(
    '/items/:productId',
    ...guard,
    ah(async (req, res) => {
      const productId = ProductId.parse(req.params.productId);
      res.json({ cart: await change(req, productId, () => 0) });
    }),
  );

  return r;
}
