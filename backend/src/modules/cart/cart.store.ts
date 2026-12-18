import { randomBytes } from 'node:crypto';
import { config } from '../../config.js';
import { AppError } from '../../lib/errors.js';
import type { TenantCtx } from '../../lib/tenant.js';
import { readyRedis } from '../../redis.js';

// One cart per (store, user): Redis HASH cart:<store>:<user> { productId: qty }, plus cart:<store>:<user>:sid,
// the 32-hex session id written on the cart's events. Both expire CART_TTL_DAYS after the last change.
// Redis holds carts only, never cached query results (project rule 1).

export type CartLines = Map<number, number>;

const key = (t: TenantCtx, userId: number) => `cart:${t.storeId}:${userId}`;
const ttl = () => config.CART_TTL_DAYS * 86_400;

async function redisCall<T>(fn: (r: Awaited<ReturnType<typeof readyRedis>>) => Promise<T>): Promise<T> {
  try {
    return await fn(await readyRedis());
  } catch (err) {
    throw new AppError(503, 'CART_UNAVAILABLE', 'The cart service is unavailable, please retry', {
      cause: (err as Error).message,
    });
  }
}

export async function readCart(t: TenantCtx, userId: number): Promise<CartLines> {
  const raw = await redisCall((r) => r.hgetall(key(t, userId)));
  const lines: CartLines = new Map();
  for (const [pid, qty] of Object.entries(raw)) {
    const p = Number(pid);
    const q = Number(qty);
    if (Number.isSafeInteger(p) && p > 0 && Number.isSafeInteger(q) && q > 0) lines.set(p, q);
  }
  return lines;
}

/** Set one line (qty 0 removes it). Returns the cart session id. */
export async function setLine(t: TenantCtx, userId: number, productId: number, qty: number): Promise<string> {
  const k = key(t, userId);
  return redisCall(async (r) => {
    const sid = (await r.get(`${k}:sid`)) ?? randomBytes(16).toString('hex');
    const m = r.multi();
    if (qty > 0) m.hset(k, String(productId), String(qty));
    else m.hdel(k, String(productId));
    m.expire(k, ttl());
    m.set(`${k}:sid`, sid, 'EX', ttl());
    await m.exec();
    return sid;
  });
}

export async function sessionId(t: TenantCtx, userId: number): Promise<string> {
  const sid = await redisCall((r) => r.get(`${key(t, userId)}:sid`));
  return sid ?? randomBytes(16).toString('hex');
}

/** After a committed checkout. The session id stays (same shopping session). */
export async function clearCart(t: TenantCtx, userId: number): Promise<void> {
  await redisCall((r) => r.del(key(t, userId)));
}
