import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import client from 'prom-client';
import { config } from '../config.js';
import { MYSQL, isMysqlError } from '../lib/errors.js';
import { logger as rootLogger, type Logger } from '../lib/logger.js';
import { registry } from '../lib/metrics.js';
import { getBatchPool, getPool } from './pool.js';
import {
  checkFence,
  evaluateFence,
  FENCE_SQL,
  type FenceRow,
  getDirectory,
  getShardPool,
  poolFor,
  routeStore,
  StoreMovedError,
} from './shards.js';

export type Isolation = 'READ UNCOMMITTED' | 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';
const ISOLATIONS: ReadonlySet<string> = new Set([
  'READ UNCOMMITTED',
  'READ COMMITTED',
  'REPEATABLE READ',
  'SERIALIZABLE',
]);

export interface TxOptions {
  /** Short name used in logs and metrics, e.g. "register", "checkout". */
  label: string;
  /** Default READ COMMITTED: we lock what we change explicitly (FOR UPDATE / UPDATE). */
  isolation?: Isolation;
  /** Defaults to TX_MAX_ATTEMPTS. 1 = no retry. */
  maxAttempts?: number;
  log?: Logger;
  /**
   * Use the checkout pool (db/pool.ts getBatchPool): `conn` accepts several `;`-separated statements in
   * one round trip, and BEGIN costs no extra round trip. For transactions on the latency-critical path.
   */
  batch?: boolean;
  /**
   * X1: the store this transaction writes. Only read when SHARDING_ENABLED=true: the transaction then runs on the
   * store's shard and its first statement is the fence (db/shards.ts); a 'moved' fence refreshes the directory and
   * the transaction runs once more on the new shard. Flag off: ignored, the primary as before.
   */
  storeId?: number;
}

const txRetries = new client.Counter({
  name: 'db_tx_retries_total',
  help: 'Transactions retried after a deadlock (1213) or lock wait timeout (1205)',
  labelNames: ['label', 'errno'] as const,
  registers: [registry],
});
const txOutcomes = new client.Counter({
  name: 'db_tx_total',
  help: 'Transactions by final outcome',
  labelNames: ['label', 'outcome'] as const,
  registers: [registry],
});

const RETRYABLE = new Set<number>([MYSQL.DEADLOCK, MYSQL.LOCK_WAIT_TIMEOUT]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Exponential backoff with jitter: base·2^(n-1) · [0.5, 1.5). Spreads retries so they do not collide again. */
export function backoffMs(attempt: number, base = config.TX_BACKOFF_BASE_MS): number {
  return Math.round(base * 2 ** (attempt - 1) * (0.5 + Math.random()));
}

type BeginConn = Pick<PoolConnection, 'query' | 'beginTransaction'>;

/**
 * BEGIN with the isolation level and, when sharding routes this transaction (fenceStore set), the store fence as
 * its first statement. Batch connections send all of it in ONE round trip (the checkout pays nothing extra);
 * the others send the fence right after BEGIN. fenceStore undefined (flag off): exactly the old statements.
 */
export async function beginTx(
  conn: BeginConn,
  isolation: Isolation,
  batch: boolean,
  fenceStore: number | undefined,
): Promise<void> {
  if (batch && fenceStore !== undefined) {
    const [res] = await conn.query(
      `SET TRANSACTION ISOLATION LEVEL ${isolation}; START TRANSACTION; ${FENCE_SQL}`,
      [fenceStore],
    );
    evaluateFence(fenceStore, ((res as unknown as RowDataPacket[][])[2] ?? [])[0] as FenceRow | undefined);
  } else if (batch) {
    await conn.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}; START TRANSACTION`);
  } else {
    await conn.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
    await conn.beginTransaction();
    if (fenceStore !== undefined) await checkFence(conn as PoolConnection, fenceStore);
  }
}

/**
 * Run `fn` inside one transaction: BEGIN → fn → COMMIT, ROLLBACK on any error.
 * Deadlock (1213) and lock-wait timeout (1205) re-run the WHOLE transaction (fn again, from scratch)
 * up to maxAttempts, each retry logged (T05 evidence). Never retried once COMMIT was sent: if COMMIT
 * itself fails the outcome is unknown and the error goes to the caller. The connection is always
 * released (destroyed if it broke).
 */
export async function withTransaction<T>(
  fn: (conn: PoolConnection, attempt: number) => Promise<T>,
  opts: TxOptions,
): Promise<T> {
  const isolation = opts.isolation ?? 'READ COMMITTED';
  if (!ISOLATIONS.has(isolation)) throw new Error(`unknown isolation level ${isolation}`);
  const maxAttempts = opts.maxAttempts ?? config.TX_MAX_ATTEMPTS;
  const log = opts.log ?? rootLogger;

  let movedRetry = false;
  for (let attempt = 1; ; attempt++) {
    const fenceStore = config.SHARDING_ENABLED ? opts.storeId : undefined;
    const kind = opts.batch ? 'batch' : 'main';
    const pool =
      fenceStore !== undefined
        ? getShardPool(await routeStore(fenceStore), kind)
        : opts.batch
          ? getBatchPool()
          : getPool();
    const conn = await pool.getConnection();
    let broken = false;
    let committing = false;
    try {
      // SET TRANSACTION applies to the next transaction on this connection only.
      await beginTx(conn, isolation, opts.batch === true, fenceStore);
      const result = await fn(conn, attempt);
      committing = true;
      await conn.commit();
      txOutcomes.inc({ label: opts.label, outcome: attempt > 1 ? 'committed_after_retry' : 'committed' });
      if (attempt > 1)
        log.info({ event: 'tx_committed_after_retry', label: opts.label, attempt }, 'tx committed');
      return result;
    } catch (err) {
      broken = Boolean((err as { fatal?: boolean }).fatal);
      if (!broken) {
        await conn.rollback().catch(() => {
          broken = true;
        });
      }
      if (err instanceof StoreMovedError && !movedRetry) {
        // the cache was stale: nothing was written here (the fence is the first statement); route again, once
        movedRetry = true;
        getDirectory().invalidate();
        log.info(
          { event: 'tx_store_moved', label: opts.label, storeId: err.storeId, movedTo: err.movedTo },
          'rerouting',
        );
        continue;
      }
      const errno = isMysqlError(err) ? err.errno : undefined;
      const retryable = !committing && errno !== undefined && RETRYABLE.has(errno);
      if (retryable && attempt < maxAttempts) {
        const wait = backoffMs(attempt);
        txRetries.inc({ label: opts.label, errno: String(errno) });
        log.warn(
          {
            event: 'tx_retry',
            label: opts.label,
            attempt,
            nextAttempt: attempt + 1,
            maxAttempts,
            errno,
            waitMs: wait,
          },
          'transaction rolled back, retrying',
        );
        await sleep(wait);
        continue;
      }
      txOutcomes.inc({ label: opts.label, outcome: retryable ? 'retries_exhausted' : 'rolled_back' });
      if (retryable)
        log.warn({ event: 'tx_retries_exhausted', label: opts.label, attempt, errno }, 'giving up');
      throw err;
    } finally {
      if (broken) conn.destroy();
      else conn.release();
    }
  }
}

/** What a single write needs: a pool (flag off) or the fenced transaction's connection (flag on). */
export type Queryable = Pick<PoolConnection, 'query'>;

/**
 * X1: a single write outside a transaction (merchant product edits, cart and product-view events). Flag off: the
 * statement runs on the tenant's pool exactly as before (one round trip, autocommit). Flag on: a short batch
 * transaction on the store's shard whose BEGIN round trip carries the fence (beginTx), so the frozen or moved copy
 * of a store is never written; 'moved' invalidates the directory and runs once more on the new shard.
 */
export async function fencedWrite<T>(
  t: { readonly storeId: number; readonly shardId?: number },
  label: string,
  write: (q: Queryable) => Promise<T>,
): Promise<T> {
  if (!config.SHARDING_ENABLED) return write(poolFor(t));
  return withTransaction((conn) => write(conn), { label, storeId: t.storeId, batch: true });
}
