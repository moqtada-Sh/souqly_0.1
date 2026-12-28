import { createHash, randomBytes } from 'node:crypto';
import { config } from '../../config.js';
import { withTransaction, type Isolation } from '../../db/tx.js';
import { AppError, MYSQL, isMysqlError } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import { fromCents, toCents } from '../../lib/money.js';
import type { TenantCtx } from '../../lib/tenant.js';
import type { Device } from '../cart/cart.repo.js';
import * as repo from './checkout.repo.js';

// The checkout transaction (T04). Rules, in order (docs/transactions.md):
//  1. READ COMMITTED; everything that is changed is locked explicitly first.
//  2. Idempotency: a committed key for this store returns its order (replay), nothing is written again.
//  3. Lock the products FOR UPDATE in ascending id order (no deadlock between checkouts, T05).
//  4. Validate under the lock: every product in the store, active, enough stock → else 409, nothing written.
//  5. Totals from the LOCKED prices, in integer cents (never the cart's or the client's prices).
//  6. Per-store order number from store_order_seq (row lock), then order, items, stock, event.
//  7. Payment authorisation; a decline rolls everything back (no order, stock unchanged).
//  8. Payment row + idempotency record, COMMIT. Deadlock/lock-wait → the whole transaction again (db/tx.ts),
//     never after COMMIT was sent.

export type Provider = 'card' | 'paypal' | 'wallet' | 'cod' | 'bank_transfer';
const ONLINE: ReadonlySet<Provider> = new Set(['card', 'paypal', 'wallet']);

/** Flat shipping below the free-shipping threshold (store policy, documented in docs/api.md). */
export const SHIPPING_FEE_CENTS = 500;
export const FREE_SHIPPING_FROM_CENTS = 5000;

export const paymentSimulation = (): boolean => config.PAYMENT_SIMULATION ?? config.NODE_ENV !== 'production';

export interface CheckoutRequest {
  shipping: { city: string; country: string };
  payment: { provider: Provider; simulate?: 'decline' };
}

export interface CheckoutInput {
  t: TenantCtx;
  userId: number;
  customerId: number;
  idemKey: string;
  request: CheckoutRequest;
  /** productId → qty (from the Redis cart) */
  lines: ReadonlyMap<number, number>;
  device: Device;
  sessionId: string;
  log: Logger;
}

export interface CheckoutResult {
  replayed: boolean;
  order: Record<string, unknown>;
  items: Record<string, unknown>[];
  payments: Record<string, unknown>[];
}

/** sha256 of the request body in a fixed field order: the same key with another body is refused. */
export function requestHash(r: CheckoutRequest): string {
  const canonical = JSON.stringify([
    r.shipping.city,
    r.shipping.country,
    r.payment.provider,
    r.payment.simulate ?? null,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

const keyReused = () =>
  new AppError(
    422,
    'IDEMPOTENCY_KEY_REUSED',
    'This Idempotency-Key was already used for a different checkout',
  );

/** Replay of a committed checkout: same user and same body, or refused (never another user's order). */
async function replay(input: CheckoutInput, idem: repo.IdemRow, hash: string): Promise<CheckoutResult> {
  if (idem.user_id !== input.userId || idem.request_hash !== hash) throw keyReused();
  const { order, items, payments } = await repo.readOrder(input.t, idem.order_id);
  if (!order) throw new AppError(500, 'IDEMPOTENCY_ORPHAN', 'Stored order not found');
  input.log.info({ event: 'checkout_replayed', orderId: idem.order_id }, 'idempotent replay');
  return { replayed: true, order, items, payments };
}

/**
 * Internal options, never taken from a request: POST /api/checkout calls checkout() without them, and its zod
 * body schema has no such field (unknown keys are stripped). Only the T05 measurement scripts pass an isolation
 * level, to compare READ COMMITTED with REPEATABLE READ on the same race (db/t05/).
 */
export interface CheckoutOptions {
  /** Default READ COMMITTED (rule 1 above). */
  isolation?: Isolation;
}

type TxOutcome = { kind: 'replay'; idem: repo.IdemRow } | { kind: 'created'; result: CheckoutResult };

export async function checkout(input: CheckoutInput, opts: CheckoutOptions = {}): Promise<CheckoutResult> {
  const { t, request } = input;
  const isolation: Isolation = opts.isolation ?? 'READ COMMITTED';
  const hash = requestHash(request);
  const online = ONLINE.has(request.payment.provider);
  if (request.payment.simulate && (!paymentSimulation() || !online)) {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'simulate is only for online payments with simulation enabled',
    );
  }
  const productIds = [...input.lines.keys()].sort((a, b) => a - b);

  let outcome: TxOutcome;
  try {
    outcome = await withTransaction<TxOutcome>(
      async (conn, attempt) => {
        // 2 + 3: idempotency, currency, locks (one round trip)
        const { idem, currency, locked } = await repo.lookupAndLock(conn, t, input.idemKey, productIds);
        if (idem) return { kind: 'replay', idem };
        if (productIds.length === 0) throw new AppError(400, 'CART_EMPTY', 'The cart is empty');

        // 4: validate under the lock
        const byId = new Map(locked.map((p) => [p.id, p]));
        let subtotal = 0;
        let itemCount = 0;
        const items: repo.OrderWrite['items'] = [];
        const view: Record<string, unknown>[] = [];
        for (const id of productIds) {
          const qty = input.lines.get(id) ?? 0;
          const p = byId.get(id);
          if (!p || p.is_active !== 1) {
            throw new AppError(409, 'PRODUCT_UNAVAILABLE', 'A product in the cart is no longer available', {
              productId: id,
            });
          }
          if (p.stock_qty < qty) {
            throw new AppError(409, 'OUT_OF_STOCK', 'Not enough stock for a product in the cart', {
              productId: id,
              requested: qty,
              available: Math.max(p.stock_qty, 0),
            });
          }
          // 5: totals from the locked price
          const unit = toCents(p.price);
          const line = unit * qty;
          subtotal += line;
          itemCount += qty;
          items.push({ p: id, q: qty, u: fromCents(unit), t: fromCents(line) });
          view.push({
            product_id: id,
            title: p.title,
            quantity: qty,
            unit_price: fromCents(unit),
            line_total: fromCents(line),
          });
        }
        const shipping = subtotal >= FREE_SHIPPING_FROM_CENTS ? 0 : SHIPPING_FEE_CENTS;
        const discount = 0;
        const total = subtotal + shipping - discount;
        const status = online ? 'paid' : 'pending';

        // 6: number, order, items, stock, event (one round trip)
        const w: repo.OrderWrite = {
          customerId: input.customerId,
          orderPrefix: `S${String(t.storeId).padStart(3, '0')}`,
          status,
          channel: input.device === 'desktop' ? 'web' : 'mobile',
          currency,
          subtotal: fromCents(subtotal),
          shippingFee: fromCents(shipping),
          discount: fromCents(discount),
          total: fromCents(total),
          itemCount,
          shippingCity: request.shipping.city,
          shippingCountry: request.shipping.country,
          items,
          sessionId: input.sessionId,
          device: input.device,
          eventProperties: JSON.stringify({
            items: itemCount,
            total: fromCents(total),
            provider: request.payment.provider,
          }),
        };
        const order = await repo.writeOrder(conn, t, w);
        if (order.stockRowsChanged !== items.length) {
          // Impossible while the rows are locked; if it ever happens, nothing is committed.
          throw new Error(`stock update touched ${order.stockRowsChanged} of ${items.length} products`);
        }

        // 7: payment (simulated provider). A decline throws → ROLLBACK of everything above.
        if (request.payment.simulate === 'decline') {
          input.log.info(
            { event: 'payment_declined', attempt, orderNumber: order.orderNumber },
            'payment declined, rolling back',
          );
          throw new AppError(
            402,
            'PAYMENT_FAILED',
            'The payment was declined. Nothing was charged and no order was created.',
          );
        }
        const payment: repo.PaymentWrite = {
          orderId: order.id,
          provider: request.payment.provider,
          status: online ? 'captured' : 'authorized',
          amount: fromCents(total),
          currency,
          providerRef: `SIM-${randomBytes(8).toString('hex')}`,
        };

        // 8: payment row + idempotency record (one round trip), then COMMIT (db/tx.ts)
        await repo.writePaymentAndKey(conn, t, payment, {
          key: input.idemKey,
          userId: input.userId,
          requestHash: hash,
        });
        return {
          kind: 'created',
          result: {
            replayed: false,
            order: {
              id: order.id,
              order_number: order.orderNumber,
              store_id: t.storeId,
              status,
              currency,
              subtotal: w.subtotal,
              shipping_fee: w.shippingFee,
              discount: w.discount,
              total: w.total,
              item_count: itemCount,
              created_at: order.createdAt,
            },
            items: view,
            payments: [
              {
                provider: payment.provider,
                status: payment.status,
                amount: payment.amount,
                currency,
                created_at: order.createdAt,
              },
            ],
          },
        };
      },
      { label: 'checkout', isolation, batch: true, log: input.log, storeId: t.storeId },
    );
  } catch (err) {
    // A concurrent request with the same key committed first: answer with its order.
    if (isMysqlError(err) && err.errno === MYSQL.DUP_ENTRY) {
      const idem = await repo.findKey(t, input.idemKey);
      if (idem) return replay(input, idem, hash);
    }
    throw err;
  }

  if (outcome.kind === 'replay') return replay(input, outcome.idem, hash);
  input.log.info(
    {
      event: 'checkout_committed',
      orderId: outcome.result.order.id,
      orderNumber: outcome.result.order.order_number,
      isolation,
    },
    'checkout committed',
  );
  return outcome.result;
}
