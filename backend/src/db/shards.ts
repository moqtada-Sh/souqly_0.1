import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import client from 'prom-client';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { registry } from '../lib/metrics.js';
import { closeRedis, getRedis } from '../redis.js';
import { H } from './hint.js';
import { closeWithPool, createAppPool, getBatchPool, getPool } from './pool.js';
import { readPreferReplica, type ReadReason, type ReadTarget } from './replica.js';

// X1 sharding (docs/sharding.md §2, §5, §8). Nothing here runs unless SHARDING_ENABLED=true: with the flag off the
// app has one database and every caller keeps its old path. Three layers keep a store's data on one shard:
//   1. the directory (shard_map on shard 0, cached here) says where a store lives;
//   2. the fence (store_shard_state on every shard, read FOR SHARE at the start of each write transaction) is the
//      final authority: a stale cache costs a retry, never a write to the wrong shard;
//   3. every statement still carries store_id = ? (project rule 2), so even a wrong pool returns no other store's rows.

export type ShardId = number;
export type DirectoryState = 'active' | 'migrating' | 'readonly';
export interface DirectoryEntry {
  shardId: ShardId;
  state: DirectoryState;
  version: number;
}
export interface DirectoryRow {
  store_id: number;
  shard_id: number;
  state: DirectoryState;
  version: number;
}

export const SHARD_MAP_CHANNEL = 'souqly:shard_map';
export const DIRECTORY_SQL = 'SELECT store_id, shard_id, state, version FROM shard_map';
export const DIRECTORY_ONE_SQL =
  'SELECT store_id, shard_id, state, version FROM shard_map WHERE store_id = ?';
/** Layer 2: first statement of every write transaction on tenant data (docs/sharding.md §2.3). */
export const FENCE_SQL =
  'SELECT state, version, moved_to FROM store_shard_state WHERE store_id = ? FOR SHARE';

const directoryEvents = new client.Counter({
  name: 'souqly_shard_directory_total',
  help: 'Shard directory cache events (refresh, invalidation, miss)',
  labelNames: ['event'] as const,
  registers: [registry],
});
const fenceRejects = new client.Counter({
  name: 'souqly_shard_fence_rejects_total',
  help: 'Write transactions refused by the store fence',
  labelNames: ['state'] as const,
  registers: [registry],
});

/**
 * Layer 1: the directory, cached. The whole map (201 rows) is reloaded when older than the TTL; a Redis message
 * `{storeId, version}` marks it stale at once (a message older than the cached version is ignored). A store the
 * cache does not know is read alone from shard 0 (one PK row). Pure apart from the injected loaders and clock.
 */
export class ShardDirectory {
  private entries = new Map<number, DirectoryEntry>();
  private loadedAt = -Infinity;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly loadAll: () => Promise<DirectoryRow[]>,
    private readonly loadOne: (storeId: number) => Promise<DirectoryRow | undefined>,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  async lookup(storeId: number): Promise<DirectoryEntry> {
    if (this.now() - this.loadedAt >= this.ttlMs) await this.refresh();
    let e = this.entries.get(storeId);
    if (!e) {
      directoryEvents.inc({ event: 'miss' });
      const row = await this.loadOne(storeId);
      if (!row) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
      e = toEntry(row);
      this.entries.set(storeId, e);
    }
    return e;
  }

  /** Reload everything (deduplicated: concurrent callers wait for the same load). */
  refresh(): Promise<void> {
    this.loading ??= this.loadAll()
      .then((rows) => {
        this.entries = new Map(rows.map((r) => [r.store_id, toEntry(r)]));
        this.loadedAt = this.now();
        directoryEvents.inc({ event: 'refresh' });
      })
      .finally(() => {
        this.loading = null;
      });
    return this.loading;
  }

  /** A change was published (mover) or seen (fence said moved): the next lookup reloads. */
  invalidate(storeId?: number, version?: number): boolean {
    if (storeId !== undefined && version !== undefined) {
      const cur = this.entries.get(storeId);
      if (cur && cur.version >= version) return false;
    }
    this.loadedAt = -Infinity;
    directoryEvents.inc({ event: 'invalidate' });
    return true;
  }

  /** Redis message body `{"storeId":201,"version":3}`; anything else only forces a reload. */
  onMessage(body: string): boolean {
    try {
      const m = JSON.parse(body) as { storeId?: unknown; version?: unknown };
      if (typeof m.storeId === 'number' && typeof m.version === 'number') {
        return this.invalidate(m.storeId, m.version);
      }
    } catch {
      /* malformed: fall through */
    }
    return this.invalidate();
  }
}

function toEntry(r: DirectoryRow): DirectoryEntry {
  return { shardId: Number(r.shard_id), state: r.state, version: Number(r.version) };
}

export type FenceRow = {
  state: 'active' | 'migrating' | 'incoming' | 'moved';
  version: number;
  moved_to: number | null;
};

/** Thrown when the fence says the store now lives elsewhere: the caller invalidates and retries once. */
export class StoreMovedError extends AppError {
  constructor(
    public readonly storeId: number,
    public readonly movedTo: number,
  ) {
    super(503, 'STORE_MOVED', 'Store moved to another shard; retry', { movedTo });
  }
}

/** Decide from the fence row (pure). Only 'active' may write; no row means this shard does not own the store. */
export function evaluateFence(storeId: number, row: FenceRow | undefined): void {
  if (row?.state === 'active') return;
  const state = row?.state ?? 'absent';
  fenceRejects.inc({ state });
  if (row?.state === 'moved' && row.moved_to !== null)
    throw new StoreMovedError(storeId, Number(row.moved_to));
  throw new AppError(503, 'STORE_MIGRATING', 'Store is being moved; retry in a few seconds', { state });
}

/** Layer 2 inside a transaction: FOR SHARE holds off the mover's freeze until this transaction ends. */
export async function checkFence(conn: PoolConnection, storeId: number): Promise<void> {
  const [rows] = await conn.query<RowDataPacket[]>(FENCE_SQL, [storeId]);
  evaluateFence(storeId, rows[0] as FenceRow | undefined);
}

// Pools: shard 0 is the existing primary pools (db/pool.ts); shard 1 gets its own small pools, created lazily.
const shardPools = new Map<string, Pool>();

export function shardTargets(): ShardId[] {
  return config.DB_SHARD1_PORT ? [0, 1] : [0];
}

export function getShardPool(shardId: ShardId, kind: 'main' | 'batch' = 'main'): Pool {
  if (shardId === 0) return kind === 'batch' ? getBatchPool() : getPool();
  if (shardId !== 1 || !config.DB_SHARD1_PORT) {
    throw new AppError(503, 'SHARD_NOT_CONFIGURED', `Shard ${shardId} is not configured`);
  }
  const key = `${shardId}:${kind}`;
  let p = shardPools.get(key);
  if (!p) {
    p = createAppPool(kind, {
      name: `shard${shardId}`,
      port: config.DB_SHARD1_PORT,
      password: config.DB_SHARD1_PASSWORD,
      connectionLimit: config.DB_SHARD_POOL_SIZE,
      tls: true,
    });
    shardPools.set(key, p);
    closeWithPool(closeShards);
  }
  return p;
}

let directory: ShardDirectory | null = null;
let subscriber: { quit(): Promise<unknown> } | null = null;

/** The process-wide directory (shard 0 holds shard_map), subscribed to the invalidation channel. */
export function getDirectory(): ShardDirectory {
  if (directory) return directory;
  const q = async (sql: string, args: unknown[] = []) =>
    (await getPool().query<RowDataPacket[]>(sql, args))[0] as unknown as DirectoryRow[];
  const dir = new ShardDirectory(
    () => q(DIRECTORY_SQL),
    async (id) => (await q(DIRECTORY_ONE_SQL, [id]))[0],
    config.SHARD_DIRECTORY_TTL_MS,
  );
  directory = dir;
  closeWithPool(closeShards);
  // A dedicated connection (a subscribed Redis client cannot run other commands). Redis down: the TTL still works.
  try {
    // enableOfflineQueue: the copy starts connecting, and the main client's 'false' would make SUBSCRIBE fail at once
    // ("Stream isn't writeable"), so the channel never worked. Queued, it subscribes as soon as it connects, and
    // ioredis subscribes again after a reconnect.
    const sub = getRedis().duplicate({ enableOfflineQueue: true });
    closeWithPool(closeRedis); // getRedis() opened the main client too: scripts close it with the pool
    sub.on('message', (_ch: string, body: string) => dir.onMessage(body));
    sub.on('error', () => undefined);
    void sub
      .subscribe(SHARD_MAP_CHANNEL)
      .catch((err: Error) =>
        logger.warn({ err: err.message }, 'shard_map invalidation channel unavailable (TTL only)'),
      );
    subscriber = sub;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'shard_map invalidation channel unavailable (TTL only)');
  }
  return dir;
}

/**
 * Which shard holds the store's data for READS: during a move ('migrating') reads keep going to the source, which is
 * still the owner until the flip. Flag off: undefined, nothing is read.
 */
export async function shardForRead(storeId: number): Promise<ShardId | undefined> {
  if (!config.SHARDING_ENABLED) return undefined;
  return (await getDirectory().lookup(storeId)).shardId;
}

/** The pool for a tenant's statements. No shardId (flag off): the very same primary pools as before. */
export function poolFor(t: { readonly shardId?: number }, kind: 'main' | 'batch' = 'main'): Pool {
  if (t.shardId === undefined) return kind === 'batch' ? getBatchPool() : getPool();
  return getShardPool(t.shardId, kind);
}

/** Same for code that has only a store id (public catalog reads): routed by the directory when the flag is on. */
export async function poolForStore(storeId: number): Promise<Pool> {
  const shardId = await shardForRead(storeId);
  return shardId === undefined ? getPool() : getShardPool(shardId);
}

/** Store id of a slug, on the global DB (shard 0 holds the real stores table). */
export const STORE_ID_BY_SLUG = `SELECT ${H} id FROM stores WHERE slug = ?`;

/**
 * Login and register name the store by slug (docs/sharding.md §2.4): slug → store id on the global DB, then the
 * store's shard. Flag off: undefined, nothing is read (callers keep their old single-database path).
 */
export async function storeOfSlug(slug: string): Promise<number | undefined> {
  if (!config.SHARDING_ENABLED) return undefined;
  const [rows] = await getPool().query<RowDataPacket[]>(STORE_ID_BY_SLUG, [slug]);
  const id = rows[0]?.id as number | undefined;
  return id === undefined ? undefined : Number(id);
}

/** Which shard serves this store for WRITES. Flag off: always shard 0, nothing is read. */
export async function routeStore(storeId: number): Promise<ShardId> {
  if (!config.SHARDING_ENABLED) return 0;
  const e = await getDirectory().lookup(storeId);
  if (e.state === 'migrating') {
    throw new AppError(503, 'STORE_MIGRATING', 'Store is being moved; retry in a few seconds');
  }
  return e.shardId;
}

/**
 * Run `fn` on every shard in parallel (docs/sharding.md §8). All or nothing: one shard down → 503, never a
 * silently partial total. Results keep the shard order.
 */
export async function scatterGather<T>(
  shards: ShardId[],
  fn: (shardId: ShardId) => Promise<T>,
): Promise<{ shardId: ShardId; result: T }[]> {
  const settled = await Promise.allSettled(shards.map((s) => fn(s)));
  const failed = settled.findIndex((r) => r.status === 'rejected');
  if (failed >= 0) {
    const reason = (settled[failed] as PromiseRejectedResult).reason as Error;
    throw new AppError(503, 'SHARD_UNAVAILABLE', `Shard ${shards[failed]} did not answer`, {
      shard: shards[failed],
      error: reason?.message,
    });
  }
  return shards.map((shardId, i) => ({
    shardId,
    result: (settled[i] as PromiseFulfilledResult<T>).value,
  }));
}

/**
 * Fence states in which a shard OWNS a store's rows for reads: 'active', and 'migrating' on the source during a move
 * (the source still serves reads until the flip). Never 'incoming' (a copy in progress) or 'moved' (the old copy
 * kept on shard 0 until the post-submission cleanup).
 */
export const OWNED = "('active','migrating')";
const OWN = (alias: string, col: string) =>
  `JOIN store_shard_state f ON f.store_id = ${alias}.${col} AND f.state IN ${OWNED}`;

/** Marketplace search on ONE shard, owned stores only; same columns, order and limit as SEARCH_MARKETPLACE. */
export const SEARCH_MARKETPLACE_OWNED = `SELECT ${H} p.id, p.store_id, p.title, p.category, p.price FROM products p ${OWN('p', 'store_id')} WHERE p.is_active = 1 AND p.title LIKE ? ORDER BY p.price LIMIT 24`;
/** ES hydration on ONE shard, owned stores only; same columns as SEARCH_HYDRATE_MARKETPLACE. */
export const HYDRATE_MARKETPLACE_OWNED = `SELECT ${H} p.id, p.store_id, p.title, p.category, p.price FROM products p ${OWN('p', 'store_id')} WHERE p.is_active = 1 AND p.id IN (?)`;
/** Owner of a product / order id (violation log), owned copies only. */
export const PRODUCT_OWNER_OWNED = `SELECT ${H} p.store_id FROM products p ${OWN('p', 'store_id')} WHERE p.id = ?`;
export const ORDER_OWNER_OWNED = `SELECT ${H} o.store_id FROM orders o ${OWN('o', 'store_id')} WHERE o.id = ?`;

/** Rows from every shard, each shard answering only for the stores it owns (one shard down: 503). */
export async function ownedAcrossShards<T>(sql: string, args: unknown[]): Promise<T[]> {
  const parts = await scatterGather(shardTargets(), async (s) => {
    const [rows] = await getShardPool(s).query<RowDataPacket[]>(sql, args);
    return rows as unknown as T[];
  });
  return parts.flatMap((p) => p.result);
}

/** Marketplace merge: all shards' owned rows, by price, the first 24 (each shard already sent its 24 cheapest). */
export function mergeByPrice<T extends { price: unknown }>(rows: T[], limit = 24): T[] {
  return [...rows].sort((a, b) => Number(a.price) - Number(b.price)).slice(0, limit);
}

/**
 * Daily GMV of one currency on ONE shard, counting only the stores this shard owns (fence 'active'): a moved
 * store's rows stay on shard 0 until the cleanup and must not be counted twice. Same columns as
 * ADMIN_DAILY_GMV_CURRENCY (sql/admin.ts); used only when SHARDING_ENABLED=true.
 */
export const GMV_OWNED_SQL =
  `SELECT ${H} DATE(o.created_at) AS d, COUNT(*) AS orders, SUM(o.total) AS gmv ` +
  `FROM stores s JOIN store_shard_state f ON f.store_id = s.id AND f.state IN ${OWNED} ` +
  'JOIN orders o ON o.store_id = s.id AND o.created_at >= ? AND o.created_at <= ? WHERE s.currency = ? GROUP BY d ORDER BY d';

export interface GmvDay {
  d: string;
  orders: number;
  gmv: string;
}

/** Exact sum of DECIMAL strings (money is never a float). */
export function addDecimal(a: string, b: string): string {
  const scale = Math.max(frac(a), frac(b));
  const sum = toScaled(a, scale) + toScaled(b, scale);
  const neg = sum < 0n;
  const digits = (neg ? -sum : sum).toString().padStart(scale + 1, '0');
  const int = digits.slice(0, digits.length - scale);
  const out = scale ? `${int}.${digits.slice(-scale)}` : int;
  return neg ? `-${out}` : out;
}
const frac = (s: string) => s.split('.')[1]?.length ?? 0;
function toScaled(s: string, scale: number): bigint {
  const neg = s.startsWith('-');
  const [i, f = ''] = (neg ? s.slice(1) : s).split('.');
  const v = BigInt((i || '0') + f.padEnd(scale, '0'));
  return neg ? -v : v;
}

/** Merge per-shard daily rows: same day → orders and gmv added; ordered by day. */
export function mergeDailyGmv(perShard: GmvDay[][]): GmvDay[] {
  const byDay = new Map<string, GmvDay>();
  for (const rows of perShard) {
    for (const r of rows) {
      const cur = byDay.get(r.d);
      byDay.set(
        r.d,
        cur
          ? { d: r.d, orders: cur.orders + Number(r.orders), gmv: addDecimal(cur.gmv, String(r.gmv)) }
          : { d: r.d, orders: Number(r.orders), gmv: String(r.gmv) },
      );
    }
  }
  return [...byDay.values()].sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
}

/** The admin report across shards: every shard answers for the stores it owns, the API adds the days up. */
/** Where one shard's part of a scatter-gather read came from, and how long it took. */
export interface ShardRead {
  shard: ShardId;
  target: ReadTarget;
  reason: ReadReason;
  waitMs?: number;
  ms: number;
}

/**
 * Admin GMV over every shard. Shard 0 keeps X2: the replica once it has caught up with the primary (GTID guard),
 * else the primary. Shard 1 has no replica: its own primary. Each part reports its source and time.
 */
export async function gmvAcrossShards(
  since: string,
  until: string,
  currency: string,
): Promise<{ rows: GmvDay[]; shards: ShardRead[] }> {
  const args = [since, until, currency];
  const parts = await scatterGather(shardTargets(), async (s) => {
    const t0 = performance.now();
    const r =
      s === 0
        ? await readPreferReplica(GMV_OWNED_SQL, args)
        : {
            rows: (await getShardPool(s).query<RowDataPacket[]>(GMV_OWNED_SQL, args))[0],
            target: 'primary' as const,
            reason: 'not_configured' as const,
            waitMs: undefined,
          };
    const info: ShardRead = {
      shard: s,
      target: r.target,
      reason: r.reason,
      ...(r.waitMs === undefined ? {} : { waitMs: r.waitMs }),
      ms: Math.round((performance.now() - t0) * 10) / 10,
    };
    return { rows: r.rows as unknown as GmvDay[], info };
  });
  return {
    rows: mergeDailyGmv(parts.map((p) => p.result.rows)),
    shards: parts.map((p) => p.result.info),
  };
}

export async function closeShards(): Promise<void> {
  const ps = [...shardPools.values()];
  shardPools.clear();
  directory = null;
  const sub = subscriber;
  subscriber = null;
  await Promise.all([...ps.map((p) => p.end()), sub?.quit().catch(() => undefined)]);
}
