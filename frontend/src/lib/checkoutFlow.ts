// Checkout safety, kept out of React so it can be tested with a mocked fetch:
// - one Idempotency-Key per checkout attempt (made when the Review step opens), reused for every retry;
// - a lock: a second click while an order is in flight sends nothing;
// - 503 TX_CONFLICT / QUERY_TIMEOUT (and a lost connection) are retried automatically, at most twice, with the
//   SAME key, so the server answers with the one order (201, or 200 + Idempotent-Replayed) and never charges twice.
import { ApiError } from './api';

export const RETRYABLE = new Set(['TX_CONFLICT', 'QUERY_TIMEOUT', 'NETWORK_ERROR']);
export const MAX_RETRIES = 2;

export const newIdempotencyKey = () => crypto.randomUUID();

export const isRetryable = (e: unknown) => e instanceof ApiError && RETRYABLE.has(e.code);

/** Run `send(key)`; on a retryable error wait a little and send again with the same key (≤ MAX_RETRIES). */
export async function sendWithRetry<T>(
  key: string,
  send: (key: string) => Promise<T>,
  onRetry?: (attempt: number, err: ApiError) => void,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send(key);
    } catch (e) {
      if (!isRetryable(e) || attempt >= MAX_RETRIES) throw e;
      onRetry?.(attempt + 1, e as ApiError);
      const after = (e as ApiError).retryAfter;
      await wait(after ? Math.min(after * 1000, 3000) : 400 * (attempt + 1));
    }
  }
}

/** A tiny in-flight lock: run() returns null (and does nothing) while a previous run is still going. */
export function createLock() {
  let busy = false;
  return {
    get busy() {
      return busy;
    },
    async run<T>(fn: () => Promise<T>): Promise<T | null> {
      if (busy) return null;
      busy = true;
      try {
        return await fn();
      } finally {
        busy = false;
      }
    },
  };
}
