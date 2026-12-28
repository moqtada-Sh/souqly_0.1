import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { config } from '../../config.js';
import { getPool, poolStats } from '../../db/pool.js';
import { readPreferReplica } from '../../db/replica.js';
import { gmvAcrossShards, shardTargets } from '../../db/shards.js';
import { ah } from '../../lib/asyncHandler.js';
import { windowStart } from '../../lib/dates.js';
import { registry } from '../../lib/metrics.js';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { readyRedis } from '../../redis.js';
import * as SQL from '../../sql/admin.js';
import { shardOverview } from './shard-overview.js';

const startedAt = Date.now();
const rows = async (sql: string, args: unknown[] = []) =>
  (await getPool().query<RowDataPacket[]>(sql, args))[0];
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Probe with its latency; never throws (a down dependency is reported, not raised). */
async function probe(fn: () => Promise<unknown>): Promise<{ ok: boolean; ms: number; error?: string }> {
  const t0 = performance.now();
  try {
    await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]);
    return { ok: true, ms: round1(performance.now() - t0) };
  } catch (err) {
    return { ok: false, ms: round1(performance.now() - t0), error: (err as Error).message };
  }
}

/** Sum of a counter over all its labels, from the /metrics registry. */
async function counter(name: string): Promise<number> {
  const m = (await registry.getMetricsAsJSON()).find((x) => x.name === name);
  return (m?.values ?? []).reduce((n, v) => n + Number(v.value), 0);
}

/** Platform admin under /api/admin: global reports on purpose (the admin role has no store). */
export function adminRouter(): Router {
  const r = Router();
  const guard = [authenticate, requireRole('admin')];

  r.get(
    '/tenants',
    ...guard,
    ah(async (_req, res) => {
      res.json({ tenants: await rows(SQL.ADMIN_TENANTS) });
    }),
  );

  r.get(
    '/stores',
    ...guard,
    ah(async (req, res) => {
      const { cursor } = z
        .object({
          cursor: z
            .string()
            .regex(/^\d{1,10}$/)
            .transform(Number)
            .optional(),
        })
        .parse(req.query);
      const stores = await rows(SQL.ADMIN_STORES, [cursor ?? 0]);
      const last = stores[stores.length - 1];
      res.json({ stores, nextCursor: stores.length === 50 && last ? String(last.id) : null });
    }),
  );

  // Daily GMV of one currency, 30 whole UTC days ending with ?until= (YYYY-MM-DD), else REPORT_ANCHOR, else the
  // newest order. ?currency= picks the currency (ISO code); default: the one with the most stores. GMV is never
  // summed across currencies (10 on the platform). The GMV statement reads the X2 replica when it is caught up with
  // the primary (db/replica.ts); readFrom says which server answered and why.
  r.get(
    '/reports/daily',
    ...guard,
    ah(async (req, res) => {
      const { until, currency } = z
        .object({
          until: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, 'until: YYYY-MM-DD')
            .optional(),
          currency: z
            .string()
            .regex(/^[A-Z]{3}$/, 'currency: ISO 4217 code')
            .optional(),
        })
        .parse(req.query);
      const end =
        (until ?? config.REPORT_ANCHOR)
          ? `${until ?? config.REPORT_ANCHOR} 23:59:59`
          : String((await rows(SQL.PLATFORM_ANCHOR))[0]?.created_at ?? new Date().toISOString().slice(0, 19));
      const since = windowStart(end, 30);
      const currencies = (await rows(SQL.ADMIN_CURRENCIES)) as { currency: string; stores: number }[];
      const cur = currency ?? currencies[0]?.currency ?? 'USD';
      const t0 = performance.now();
      // X1: with sharding on, every shard answers for the stores it owns (scatter-gather, db/shards.ts)
      // shard 0's part still reads the replica behind the GTID guard; readFrom.shards has each part's source and time
      const read = config.SHARDING_ENABLED
        ? await gmvAcrossShards(since, end, cur).then((g) => ({
            rows: g.rows,
            target: `shards:${shardTargets().join(',')}`,
            reason: 'scatter_gather',
            waitMs: g.shards.find((p) => p.shard === 0)?.waitMs,
            shards: g.shards,
          }))
        : await readPreferReplica(SQL.ADMIN_DAILY_GMV_CURRENCY, [since, end, cur]);
      res.json({
        since,
        until: end,
        currency: cur,
        currencies,
        days: read.rows,
        ms: round1(performance.now() - t0),
        readFrom: {
          target: read.target,
          reason: read.reason,
          waitMs: read.waitMs,
          ...('shards' in read ? { shards: read.shards } : {}),
        },
      });
    }),
  );

  // X1 shard map page: which store is on which shard, each shard's state. Read-only, admin only.
  r.get(
    '/shards',
    ...guard,
    ah(async (_req, res) => {
      res.json(await shardOverview());
    }),
  );

  r.get(
    '/health',
    ...guard,
    ah(async (_req, res) => {
      const [db, redis] = await Promise.all([
        probe(() => getPool().query('SELECT 1')),
        probe(async () => (await readyRedis(3000)).ping()),
      ]);
      res.json({
        status: db.ok && redis.ok ? 'ok' : 'degraded',
        uptimeS: Math.round((Date.now() - startedAt) / 1000),
        db: { ...db, pool: poolStats() },
        redis,
        counters: {
          queryTimeouts: await counter('db_query_timeouts_total'),
          txRetries: await counter('db_tx_retries_total'),
          tenantViolationAttempts: await counter('souqly_tenant_violation_attempts_total'),
          loginFailures: await counter('souqly_login_failures_total'),
        },
        memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      });
    }),
  );

  return r;
}
