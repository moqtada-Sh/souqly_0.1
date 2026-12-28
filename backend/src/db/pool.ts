import mysql from 'mysql2/promise';
import client from 'prom-client';
import { config } from '../config.js';
import { timeDb } from '../lib/dbClock.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { registry } from '../lib/metrics.js';

// The web app connects ONLY as souqly_app (the project rules). Created lazily, so tests and
// tooling that never touch the database can import the app without a tunnel.
let pool: mysql.Pool | null = null;
let batchPool: mysql.Pool | null = null;

/** Another server than the primary: X1 shard 1 (db/shards.ts). Same user and database, its own port and password. */
export interface PoolTarget {
  name: string;
  port: number;
  password: string;
  connectionLimit: number;
  /** The shard requires TLS (require_secure_transport); the certificate is self-signed, the link is the tunnel. */
  tls: boolean;
}

/** main and batch: the primary. replica: the X2 replica (db/replica.ts), same user, DB_REPLICA_PORT. */
export function createAppPool(kind: 'main' | 'batch' | 'replica', target?: PoolTarget): mysql.Pool {
  if (target && !target.password) {
    throw new AppError(
      503,
      'DB_NOT_CONFIGURED',
      `Password of ${target.name} is not configured (backend/.env)`,
    );
  }
  if (!target && !config.DB_PASSWORD) {
    throw new AppError(503, 'DB_NOT_CONFIGURED', 'Database password is not configured (backend/.env)');
  }
  const p = mysql.createPool({
    host: config.DB_HOST,
    port: target?.port ?? (kind === 'replica' ? (config.DB_REPLICA_PORT ?? config.DB_PORT) : config.DB_PORT),
    user: config.DB_USER,
    password: target?.password ?? config.DB_PASSWORD,
    database: config.DB_NAME,
    connectionLimit:
      target?.connectionLimit ??
      (kind === 'main'
        ? config.DB_POOL_SIZE
        : kind === 'batch'
          ? config.DB_BATCH_POOL_SIZE
          : config.DB_REPLICA_POOL_SIZE),
    ...(target?.tls ? { ssl: { rejectUnauthorized: false } } : {}),
    waitForConnections: true,
    queueLimit: 500,
    connectTimeout: 10_000,
    enableKeepAlive: true,
    // Dates come back exactly as stored (no JS Date / local-time shifts) and the session runs in UTC.
    timezone: '+00:00',
    dateStrings: true,
    // Positional `?` placeholders only (the shape of db/t01/queries.js).
    namedPlaceholders: false,
    // Only the checkout pool may send several statements in one round trip (see getBatchPool).
    multipleStatements: kind === 'batch',
    // DECIMAL stays a string (money is never a float). BIGINT is a number while it is
    // safe (< 2^53) and a string beyond that.
    decimalNumbers: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
    // caching_sha2_password on a non-TLS link needs the RSA key; the link is the SSH tunnel.
    allowPublicKeyRetrieval: config.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
  });
  p.on('connection', (conn) => {
    conn.query(
      kind !== 'batch'
        ? "SET time_zone = '+00:00'"
        : // A checkout waits at most DB_TX_LOCK_WAIT_S for a row lock (server default 50 s), then 1205 → retry.
          `SET time_zone = '+00:00', innodb_lock_wait_timeout = ${config.DB_TX_LOCK_WAIT_S}`,
    );
  });
  // Every query feeds the request's DB clock (Server-Timing: db;dur=…), including connections handed out
  // for transactions (db/tx.ts).
  timeQueries(p);
  const getConnection = p.getConnection.bind(p);
  p.getConnection = async () => timeQueries(await getConnection());
  logger.info(
    {
      host: config.DB_HOST,
      port: target?.port ?? (kind === 'replica' ? config.DB_REPLICA_PORT : config.DB_PORT),
      db: config.DB_NAME,
      user: config.DB_USER,
      kind,
      shard: target?.name,
    },
    'mysql pool created',
  );
  return p;
}

export function getPool(): mysql.Pool {
  pool ??= createAppPool('main');
  return pool;
}

/**
 * Same user (souqly_app), separate small pool with multipleStatements on, used ONLY by db/tx.ts when a
 * transaction asks for `batch: true` (checkout). Over the SSH tunnel every round trip costs ~100 ms, so the
 * checkout sends its statements in a few batches instead of one by one. Every value still goes through
 * `?` placeholders (escaped by mysql2); no statement text is ever built from input.
 */
export function getBatchPool(): mysql.Pool {
  batchPool ??= createAppPool('batch');
  return batchPool;
}

const timed = new WeakSet<object>();
type Timeable = mysql.Pool | mysql.PoolConnection;

/** Route a pool's or connection's statements through timeDb (once per object). */
function timeQueries<T extends Timeable>(target: T): T {
  if (timed.has(target)) return target;
  timed.add(target);
  const query = target.query.bind(target);
  const execute = target.execute.bind(target);
  target.query = ((...args: Parameters<typeof query>) => timeDb(() => query(...args))) as typeof target.query;
  target.execute = ((...args: Parameters<typeof execute>) =>
    timeDb(() => execute(...args))) as typeof target.execute;
  if ('commit' in target) {
    const c = target;
    for (const m of ['beginTransaction', 'commit', 'rollback'] as const) {
      const fn = c[m].bind(c);
      c[m] = (() => timeDb(fn)) as (typeof c)[typeof m];
    }
  }
  return target;
}

const closers: (() => Promise<void>)[] = [];
/** Pools opened elsewhere (X1 shard pools, the directory subscriber) close with these, so scripts exit. */
export function closeWithPool(fn: () => Promise<void>): void {
  if (!closers.includes(fn)) closers.push(fn);
}

export async function closePool(): Promise<void> {
  const ps = [pool, batchPool].filter((p): p is mysql.Pool => p !== null);
  pool = null;
  batchPool = null;
  await Promise.all([...ps.map((p) => p.end()), ...closers.splice(0).map((f) => f())]);
}

export interface PoolStats {
  size: number;
  total: number;
  free: number;
  queued: number;
}

// mysql2 does not expose pool counters publicly; read the internal arrays defensively.
interface PoolInternals {
  _allConnections?: { length: number };
  _freeConnections?: { length: number };
  _connectionQueue?: { length: number };
}

export function poolStats(): PoolStats | null {
  if (!pool) return null;
  const core = (pool as unknown as { pool?: PoolInternals }).pool ?? {};
  return {
    size: config.DB_POOL_SIZE,
    total: core._allConnections?.length ?? 0,
    free: core._freeConnections?.length ?? 0,
    queued: core._connectionQueue?.length ?? 0,
  };
}

new client.Gauge({
  name: 'db_pool_connections',
  help: 'MySQL pool connections by state',
  labelNames: ['state'] as const,
  registers: [registry],
  collect() {
    const s = poolStats();
    this.set({ state: 'total' }, s?.total ?? 0);
    this.set({ state: 'free' }, s?.free ?? 0);
    this.set({ state: 'queued' }, s?.queued ?? 0);
  },
});
