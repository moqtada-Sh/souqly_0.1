import type { Request, RequestHandler } from 'express';
import { newDbClock, withDbClock, type DbClock } from '../lib/dbClock.js';
import { httpDuration } from '../lib/metrics.js';

const QUIET_ROUTES = new Set(['/health', '/metrics']);

/** Route pattern (e.g. /api/stores/:slug), never the raw URL, so metric labels stay bounded. */
export function routeLabel(req: Request): string {
  const route = (req.route as { path?: unknown } | undefined)?.path;
  return typeof route === 'string' ? `${req.baseUrl}${route}` : 'unmatched';
}

const ms = (ns: bigint) => Number(ns) / 1e6;
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Per-request latency:
 *  - response headers `Server-Timing: db;dur=…;desc="N queries", app;dur=…, total;dur=…` and
 *    `X-Response-Time: …ms` (visible in the browser's network panel), set just before the headers go out;
 *  - one pino line (requestId, route, status, ms, dbMs, queries);
 *  - the http_request_duration_seconds histogram on /metrics.
 * db = wall time with at least one query in flight (lib/dbClock.ts); app = the rest of the handler.
 */
export const timing: RequestHandler = (req, res, next) => {
  const start = process.hrtime.bigint();
  const clock = newDbClock();
  res.locals.dbClock = clock;

  const writeHead = res.writeHead.bind(res) as (...a: unknown[]) => typeof res;
  res.writeHead = ((...args: unknown[]) => {
    if (!res.headersSent) {
      const total = ms(process.hrtime.bigint() - start);
      const db = Math.min(clock.busyMs, total);
      // X3: Elasticsearch time (search routes only), reported next to db; it is part of app.
      const esMs = typeof res.locals.esMs === 'number' ? `, es;dur=${round1(res.locals.esMs as number)}` : '';
      res.setHeader(
        'Server-Timing',
        `db;dur=${round1(db)};desc="${clock.queries} queries", app;dur=${round1(total - db)}${esMs}, total;dur=${round1(total)}`,
      );
      res.setHeader('X-Response-Time', `${round1(total)}ms`);
    }
    return writeHead(...args);
  }) as typeof res.writeHead;

  res.on('finish', () => {
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    const route = routeLabel(req);
    httpDuration.observe({ route, method: req.method, status_code: String(res.statusCode) }, seconds);
    const line = {
      method: req.method,
      route,
      url: req.originalUrl,
      status: res.statusCode,
      ms: round1(seconds * 1000),
      dbMs: round1(clock.busyMs),
      queries: clock.queries,
    };
    if (QUIET_ROUTES.has(route)) req.log.debug(line, 'request');
    else if (res.statusCode >= 500) req.log.error(line, 'request');
    else req.log.info(line, 'request');
  });

  next();
};

/**
 * Makes the request's DB clock current for the rest of the chain. Mounted AFTER the body parser:
 * the parser resumes from stream callbacks, which do not keep the async context.
 */
export const dbClockScope: RequestHandler = (_req, res, next) => {
  const clock = res.locals.dbClock as DbClock | undefined;
  if (clock) withDbClock(clock, next);
  else next();
};
