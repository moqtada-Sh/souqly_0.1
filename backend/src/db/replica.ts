import type mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import client from 'prom-client';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { registry } from '../lib/metrics.js';
import { createAppPool, getPool } from './pool.js';

// X2 read/write split, for the admin GMV report only (a heavy global read that can be a little behind).
// The replica is a second mysqld on the same server (3307, read-only, GTID replication from the primary), reached
// through the tunnel (-L 13307). Same user, souqly_app: it exists on the replica because the replica is a CLONE of
// the primary. Every other statement keeps using the primary.
//
// Lag guard without extra privileges: read the primary's gtid_executed, then WAIT_FOR_EXECUTED_GTID_SET on the
// replica with a timeout of REPLICA_LAG_GUARD_S. If the replica has applied everything the primary had committed when
// the request started, the report reads the replica (no stale answer); if not within the guard, or on any replica
// error, the primary answers. Seconds_Behind_Source would need REPLICATION CLIENT for souqly_app; this needs nothing.
//
// The guard is 1 s by default: the admin report's target is under 2 s, and a lagging replica costs the whole wait
// before the primary answers (worst case = guard + the report on the primary). With 5 s a lagging replica alone would
// break the target. The measured apply lag is milliseconds (evidence/x2/lag_*.md), so 1 s still leaves the replica
// answering whenever it is healthy; anything slower is alert territory (ReplicaLagHigh at 30 s).

let replicaPool: mysql.Pool | null = null;

export function replicaConfigured(): boolean {
  return config.DB_REPLICA_PORT !== undefined;
}

function getReplicaPool(): mysql.Pool {
  replicaPool ??= createAppPool('replica');
  return replicaPool;
}

export async function closeReplicaPool(): Promise<void> {
  const p = replicaPool;
  replicaPool = null;
  await p?.end();
}

export type ReadTarget = 'replica' | 'primary';
export type ReadReason = 'ok' | 'not_configured' | 'lag_guard' | 'replica_error';
export interface ReadResult {
  rows: RowDataPacket[];
  target: ReadTarget;
  reason: ReadReason;
  /** Time spent waiting for the replica to reach the primary's GTID set (ms), when it was asked. */
  waitMs?: number;
}

const reads = new client.Counter({
  name: 'souqly_replica_reads_total',
  help: 'Admin report reads by target (replica, or primary as fallback) and reason',
  labelNames: ['target', 'reason'] as const,
  registers: [registry],
});

export interface ReadDeps {
  primaryGtid: () => Promise<string>;
  /** 0 = applied within the timeout, 1 = timeout (WAIT_FOR_EXECUTED_GTID_SET). */
  replicaWait: (gtid: string, timeoutS: number) => Promise<number>;
  onReplica: () => Promise<RowDataPacket[]>;
  onPrimary: () => Promise<RowDataPacket[]>;
}

/** The decision, without I/O of its own (tests drive it with fakes). */
export async function preferReplica(
  deps: ReadDeps,
  configured: boolean,
  guardS: number,
): Promise<ReadResult> {
  let reason: ReadReason = 'not_configured';
  let waitMs: number | undefined;
  if (configured) {
    try {
      const gtid = await deps.primaryGtid();
      const t0 = performance.now();
      const timedOut = (await deps.replicaWait(gtid, guardS)) !== 0;
      waitMs = Math.round((performance.now() - t0) * 10) / 10;
      if (!timedOut) {
        const rows = await deps.onReplica();
        reads.inc({ target: 'replica', reason: 'ok' });
        return { rows, target: 'replica', reason: 'ok', waitMs };
      }
      reason = 'lag_guard';
    } catch (err) {
      reason = 'replica_error';
      logger.warn({ err: (err as Error).message }, 'replica read failed, using the primary');
    }
  }
  const rows = await deps.onPrimary();
  reads.inc({ target: 'primary', reason });
  return { rows, target: 'primary', reason, ...(waitMs === undefined ? {} : { waitMs }) };
}

/** Run one read statement on the replica when it is caught up, else on the primary. */
export async function readPreferReplica(sql: string, args: unknown[]): Promise<ReadResult> {
  return preferReplica(
    {
      primaryGtid: async () => {
        const [r] = await getPool().query<RowDataPacket[]>('SELECT @@global.gtid_executed AS g');
        return String(r[0]?.g ?? '');
      },
      replicaWait: async (gtid, timeoutS) => {
        // Applied GTIDs stay applied: the report, on any replica connection, sees at least what the wait saw.
        const [r] = await getReplicaPool().query<RowDataPacket[]>(
          'SELECT WAIT_FOR_EXECUTED_GTID_SET(?, ?) AS r',
          [gtid, timeoutS],
        );
        return Number(r[0]?.r);
      },
      onReplica: async () => (await getReplicaPool().query<RowDataPacket[]>(sql, args))[0],
      onPrimary: async () => (await getPool().query<RowDataPacket[]>(sql, args))[0],
    },
    replicaConfigured(),
    config.REPLICA_LAG_GUARD_S,
  );
}
