import { apiRaw } from '@/lib/api';
import type { CheckoutResponse, Provider } from './types';

export interface CheckoutBody {
  shipping: { city: string; country: string };
  payment: { provider: Provider; simulate?: 'decline' };
}
export interface CheckoutResult extends CheckoutResponse {
  /** 200 + `Idempotent-Replayed: true`: the same key again, the first order is returned, nothing charged twice. */
  replayed: boolean;
}

/** Never retried by TanStack Query: the checkout flow retries itself, with the same key (lib/checkoutFlow.ts). */
export async function placeOrder(key: string, body: CheckoutBody, signal?: AbortSignal): Promise<CheckoutResult> {
  const r = await apiRaw<CheckoutResponse>('/checkout', { method: 'POST', body, headers: { 'Idempotency-Key': key }, signal, timeoutMs: 60_000 });
  return { ...r.data, replayed: r.headers.get('Idempotent-Replayed') === 'true' };
}
