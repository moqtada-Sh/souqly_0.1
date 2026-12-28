// X1: the shard map for the admin page and /metrics: which store is on which shard, each shard's state and whether
// the API can reach it. Read-only. The directory (shards, shard_map) and the store names live on shard 0 (200 rows,
// PK reads); each configured shard answers its own fence counts (store_shard_state, one row per store copy).
import type { RowDataPacket } from 'mysql2/promise';
import client from 'prom-client';
import { config } from '../../config.js';
import { getPool } from '../../db/pool.js';
import { getShardPool, shardTargets, type ShardId } from '../../db/shards.js';
import { registry } from '../../lib/metrics.js';
import * as SQL from '../../sql/admin.js';

export interface ShardInfo {
  shardId: number;
  name: string;
  /** shards.status in the directory (active | draining | down) */
  status: string;
  idBase: number;
  /** the API has a connection setting for it (DB_SHARD1_PORT for shard 1) */
  configured: boolean;
  reachable: boolean;
  ms: number;
  error?: string;
  /** stores the directory places on this shard, by shard_map.state */
  stores: Record<string, number>;
  /** the fence rows on this shard (store copies): active, incoming, migrating, moved */
  fence: Record<string, number>;
}

export interface StorePlacement {
  storeId: number;
  name: string;
  slug: string;
  currency: string;
  plan: string;
  shardId: number;
  state: string;
  version: number;
  updatedAt: string;
}

export interface ShardOverview {
  shardingEnabled: boolean;
  shards: ShardInfo[];
  stores: StorePlacement[];
  ms: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

async function fenceOf(shardId: ShardId): Promise<{ ok: boolean; ms: number; error?: string; fence: Record<string, number> }> {
  const t0 = performance.now();
  try {
    const pool = getShardPool(shardId);
    const [rows] = await Promise.race([
      pool.query<RowDataPacket[]>(SQL.ADMIN_SHARD_FENCE),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
    ]);
    const fence: Record<string, number> = {};
    for (const r of rows) fence[String(r.state)] = Number(r.n);
    return { ok: true, ms: round1(performance.now() - t0), fence };
  } catch (err) {
    return { ok: false, ms: round1(performance.now() - t0), error: (err as Error).message, fence: {} };
  }
}

export async function shardOverview(): Promise<ShardOverview> {
  const t0 = performance.now();
  const pool = getPool();
  const configured = new Set<number>(shardTargets());
  const [[shardRows], [mapRows], ...fences] = await Promise.all([
    pool.query<RowDataPacket[]>(SQL.ADMIN_SHARDS),
    pool.query<RowDataPacket[]>(SQL.ADMIN_SHARD_MAP),
    ...shardTargets().map((s) => fenceOf(s)),
  ]);
  const stores: StorePlacement[] = mapRows.map((r) => ({
    storeId: Number(r.store_id),
    name: String(r.name),
    slug: String(r.slug),
    currency: String(r.currency),
    plan: String(r.plan),
    shardId: Number(r.shard_id),
    state: String(r.state),
    version: Number(r.version),
    updatedAt: new Date(r.updated_at as string).toISOString(),
  }));
  const shards: ShardInfo[] = shardRows.map((r) => {
    const id = Number(r.shard_id);
    const f = configured.has(id) ? fences[shardTargets().indexOf(id as ShardId)] : undefined;
    const counts: Record<string, number> = {};
    for (const s of stores) if (s.shardId === id) counts[s.state] = (counts[s.state] ?? 0) + 1;
    return {
      shardId: id,
      name: String(r.name),
      status: String(r.status),
      idBase: Number(r.id_base),
      configured: Boolean(f),
      reachable: f?.ok ?? false,
      ms: f?.ms ?? 0,
      ...(f?.error ? { error: f.error } : f ? {} : { error: 'not configured' }),
      stores: counts,
      fence: f?.fence ?? {},
    };
  });
  return { shardingEnabled: config.SHARDING_ENABLED, shards, stores, ms: round1(performance.now() - t0) };
}

/** /metrics reads the overview at most every 15 s (one Prometheus scrape interval), never per scrape. */
let cached: { at: number; value: Promise<ShardOverview> } | null = null;
export function cachedShardOverview(maxAgeMs = 15_000): Promise<ShardOverview> {
  if (!cached || Date.now() - cached.at > maxAgeMs) {
    const value = shardOverview();
    cached = { at: Date.now(), value };
    value.catch(() => {
      cached = null;
    });
  }
  return cached.value;
}

// Grafana "Shards" panels (ops/monitoring): stores per shard and state, the API's view of each shard, and one
// series per store whose value is its shard id (200 stores: bounded). Collected from the 15 s cache.
new client.Gauge({
  name: 'souqly_shard_stores',
  help: 'Stores the directory places on each shard, by shard_map state',
  labelNames: ['shard', 'state'] as const,
  registers: [registry],
  async collect() {
    this.reset();
    const o = await cachedShardOverview().catch(() => null);
    for (const s of o?.shards ?? []) {
      for (const [state, n] of Object.entries(s.stores)) this.set({ shard: String(s.shardId), state }, n);
    }
  },
});

new client.Gauge({
  name: 'souqly_shard_reachable',
  help: 'The API reached the shard on its last check (1) or not (0)',
  labelNames: ['shard'] as const,
  registers: [registry],
  async collect() {
    this.reset();
    const o = await cachedShardOverview().catch(() => null);
    for (const s of o?.shards ?? []) if (s.configured) this.set({ shard: String(s.shardId) }, s.reachable ? 1 : 0);
  },
});

new client.Gauge({
  name: 'souqly_store_shard',
  help: 'The shard that serves each store (value = shard id), with its directory state',
  labelNames: ['store_id', 'store', 'state'] as const,
  registers: [registry],
  async collect() {
    this.reset();
    const o = await cachedShardOverview().catch(() => null);
    for (const s of o?.stores ?? []) this.set({ store_id: String(s.storeId), store: s.slug, state: s.state }, s.shardId);
  },
});
