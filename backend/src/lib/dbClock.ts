import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request database clock behind the Server-Timing header. `busyMs` is wall time during which at
 * least one query of the request was in flight: two queries run in parallel count once, so
 * db + app never exceeds the total. `queries` counts statements.
 */
export interface DbClock {
  queries: number;
  busyMs: number;
  active: number;
  since: bigint;
}

const store = new AsyncLocalStorage<DbClock>();

export function newDbClock(): DbClock {
  return { queries: 0, busyMs: 0, active: 0, since: 0n };
}

/** Run `fn` (and everything it awaits) with `clock` as the request's database clock. */
export function withDbClock<T>(clock: DbClock, fn: () => T): T {
  return store.run(clock, fn);
}

/** Time one database call against the current request's clock (no clock: just run it). */
export async function timeDb<T>(fn: () => Promise<T>): Promise<T> {
  const c = store.getStore();
  if (!c) return fn();
  c.queries += 1;
  if (c.active++ === 0) c.since = process.hrtime.bigint();
  try {
    return await fn();
  } finally {
    if (--c.active === 0) c.busyMs += Number(process.hrtime.bigint() - c.since) / 1e6;
  }
}
