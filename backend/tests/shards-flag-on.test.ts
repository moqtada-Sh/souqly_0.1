import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// X1 with SHARDING_ENABLED=true, against a fake two-shard world (no database, no Redis): the pools module is
// replaced, so every statement the code sends is answered from the tables below. Store 201 was moved to shard 1;
// shard 0 still holds its old copy, fenced 'moved' (no deletion before submission). Store 5 lives on shard 0;
// store 7 is being copied to shard 1 ('incoming' there, still 'active' on shard 0).

type Fence = { state: string; version: number; moved_to: number | null };
type Order = { store_id: number; currency: string; created_at: string; total: string };
type Product = { id: number; store_id: number; title: string; category: string; price: string };

const fenceOf = (shard: number): Map<number, Fence> => world.fence[shard] ?? new Map<number, Fence>();

const world = vi.hoisted(() => ({
  shardMap: new Map<number, { shard_id: number; state: string; version: number }>(),
  fence: [new Map<number, Fence>(), new Map<number, Fence>()],
  products: [[] as Product[], [] as Product[]],
  orders: [[] as Order[], [] as Order[]],
  down: new Set<number>(),
  log: [] as { shard: number; sql: string; params?: unknown }[],
  writes: [] as { shard: number; sql: string }[],
  commits: [] as number[],
  rollbacks: [] as number[],
  replicaReads: [] as string[],
  duplicateOptions: [] as (Record<string, unknown> | undefined)[],
}));

// the real config is frozen: the code under test gets a mutable copy, so the flag can be switched per test
vi.mock('../src/config.js', async (importOriginal) => {
  const real: { config: object } = await importOriginal();
  return { ...real, config: { ...real.config } };
});

vi.mock('../src/redis.js', () => ({
  getRedis: () => ({
    duplicate: (opts?: Record<string, unknown>) => {
      world.duplicateOptions.push(opts);
      return { on: () => undefined, subscribe: async () => 1, quit: async () => 'OK' };
    },
  }),
  closeRedis: async () => undefined,
  readyRedis: async () => {
    throw new Error('no redis in this test');
  },
}));

vi.mock('../src/db/pool.js', () => {
  const OWNED = new Set(['active', 'migrating']);
  const answer = (shard: number, sql: string, params: unknown[] = []): unknown => {
    world.log.push({ shard, sql, params });
    if (world.down.has(shard)) throw new Error(`connect ECONNREFUSED shard ${shard}`);
    if (sql.includes('FROM shard_map')) {
      const rows = [...world.shardMap].map(([store_id, r]) => ({ store_id, ...r }));
      return sql.includes('WHERE store_id') ? rows.filter((r) => r.store_id === params[0]) : rows;
    }
    if (sql.includes('FROM products p JOIN store_shard_state')) {
      const own = (p: Product) => OWNED.has(fenceOf(shard).get(p.store_id)?.state ?? '');
      const mine = (world.products[shard] ?? []).filter(own);
      if (sql.includes('title LIKE'))
        return mine.sort((a, b) => Number(a.price) - Number(b.price)).slice(0, 24);
      if (sql.includes('id IN')) return mine.filter((p) => (params[0] as number[]).includes(p.id));
      if (sql.includes('p.id = ?'))
        return mine.filter((p) => p.id === params[0]).map((p) => ({ store_id: p.store_id }));
    }
    if (sql.includes('SUM(o.total) AS gmv')) {
      // GMV_OWNED_SQL: orders of owned stores in [since, until], one currency, per day
      const [since, until, currency] = params as string[];
      const days = new Map<string, { d: string; orders: number; gmv: string }>();
      for (const o of world.orders[shard] ?? []) {
        if (!OWNED.has(fenceOf(shard).get(o.store_id)?.state ?? '')) continue;
        if (o.currency !== currency || o.created_at < (since ?? '') || o.created_at > (until ?? '')) continue;
        const d = o.created_at.slice(0, 10);
        const cur = days.get(d);
        days.set(d, {
          d,
          orders: (cur?.orders ?? 0) + 1,
          gmv: (Number(cur?.gmv ?? 0) + Number(o.total)).toFixed(2),
        });
      }
      return [...days.values()];
    }
    if (sql.includes('FROM store_shard_state WHERE store_id = ?')) {
      const f = fenceOf(shard).get(params[0] as number);
      return f ? [f] : [];
    }
    world.writes.push({ shard, sql });
    return { affectedRows: 1, insertId: 77 };
  };
  const pool = (shard: number) => ({
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes('START TRANSACTION') && sql.includes('FOR SHARE')) {
        return [
          [{}, {}, answer(shard, 'SELECT state FROM store_shard_state WHERE store_id = ?', params)],
          [],
        ];
      }
      if (sql.startsWith('SET TRANSACTION')) return [[{}], []];
      return [answer(shard, sql, params), []];
    },
    getConnection: async () => ({
      query: async (sql: string, params?: unknown[]) => pool(shard).query(sql, params),
      beginTransaction: async () => undefined,
      commit: async () => void world.commits.push(shard),
      rollback: async () => void world.rollbacks.push(shard),
      release: () => undefined,
      destroy: () => undefined,
    }),
    end: async () => undefined,
    shard,
  });
  const p0 = pool(0);
  const b0 = pool(0);
  return {
    getPool: () => p0,
    getBatchPool: () => b0,
    createAppPool: () => pool(1),
    closePool: async () => undefined,
    closeWithPool: () => undefined,
    poolStats: () => null,
  };
});

// X2 on shard 0: the replica path answers from shard 0's tables and records that it was used
vi.mock('../src/db/replica.js', async () => {
  const pools = await import('../src/db/pool.js');
  return {
    readPreferReplica: async (sql: string, args: unknown[]) => {
      world.replicaReads.push(sql);
      const [rows] = (await pools.getPool().query(sql, args)) as [unknown[], unknown];
      return { rows, target: 'replica', reason: 'ok', waitMs: 1.5 };
    },
  };
});

const { config } = await import('../src/config.js');
const shards = await import('../src/db/shards.js');
const { fencedWrite } = await import('../src/db/tx.js');
const catalog = await import('../src/modules/catalog/catalog.repo.js');
const { trustedStoreId } = await import('../src/lib/tenant.js');

const saved = { ...config };
const t201 = { storeId: trustedStoreId(201), tenantId: 9 };
const prod = (id: number, store_id: number, price: string): Product => ({
  id,
  store_id,
  title: `lamp ${id}`,
  category: 'home',
  price,
});

beforeEach(() => {
  Object.assign(config, {
    SHARDING_ENABLED: true,
    DB_SHARD1_PORT: 13308,
    DB_SHARD1_PASSWORD: 'unused-in-fake',
  });
  world.shardMap = new Map([
    [201, { shard_id: 1, state: 'active', version: 4 }],
    [5, { shard_id: 0, state: 'active', version: 1 }],
    [7, { shard_id: 0, state: 'active', version: 2 }],
  ]);
  world.fence = [
    new Map<number, Fence>([
      [201, { state: 'moved', version: 3, moved_to: 1 }],
      [5, { state: 'active', version: 1, moved_to: null }],
      [7, { state: 'active', version: 2, moved_to: null }],
    ]),
    new Map<number, Fence>([
      [201, { state: 'active', version: 3, moved_to: null }],
      [7, { state: 'incoming', version: 1, moved_to: null }],
    ]),
  ];
  world.products = [
    [prod(900, 201, '1.00'), prod(10, 5, '5.00'), prod(70, 7, '7.00')],
    [prod(900, 201, '2.00'), prod(70, 7, '7.00')],
  ];
  world.orders = [
    [
      { store_id: 5, currency: 'USD', created_at: '2026-09-10 10:00:00', total: '10.00' },
      { store_id: 201, currency: 'USD', created_at: '2026-09-10 11:00:00', total: '99.00' }, // moved copy
    ],
    [
      { store_id: 201, currency: 'USD', created_at: '2026-09-10 12:00:00', total: '2.50' },
      { store_id: 201, currency: 'USD', created_at: '2026-12-18 09:00:00', total: '54.90' }, // after the window
      { store_id: 7, currency: 'USD', created_at: '2026-09-10 13:00:00', total: '7.00' }, // incoming copy
    ],
  ];
  world.down = new Set();
  world.log = [];
  world.writes = [];
  world.commits = [];
  world.rollbacks = [];
  world.replicaReads = [];
});
afterEach(async () => {
  await shards.closeShards();
  Object.assign(config, saved);
});

const write = (q: { query: (sql: string, p: unknown[]) => Promise<unknown> }) =>
  q.query('INSERT INTO events (store_id) VALUES (?)', [201]);

describe('directory invalidation channel (flag on)', () => {
  it('subscribes on a copy of the Redis client that queues SUBSCRIBE until it connects', () => {
    shards.getDirectory();
    expect(world.duplicateOptions.at(-1)).toEqual({ enableOfflineQueue: true });
  });
});

describe('single writes outside a transaction (flag on)', () => {
  it('run in a short transaction on the owning shard, fence in the BEGIN round trip, then commit', async () => {
    await fencedWrite(t201, 'product_view', write);
    expect(world.writes).toEqual([{ shard: 1, sql: 'INSERT INTO events (store_id) VALUES (?)' }]);
    expect(world.commits).toEqual([1]);
  });

  it('a frozen store (fence migrating) is refused before the write', async () => {
    fenceOf(1).set(201, { state: 'migrating', version: 4, moved_to: null });
    await expect(fencedWrite(t201, 'cart_event', write)).rejects.toMatchObject({ code: 'STORE_MIGRATING' });
    expect(world.writes).toEqual([]);
    expect(world.rollbacks).toEqual([1]);
  });

  it('directory says migrating: 503 without touching any shard', async () => {
    world.shardMap.set(201, { shard_id: 1, state: 'migrating', version: 5 });
    await expect(fencedWrite(t201, 'product_update', write)).rejects.toMatchObject({
      code: 'STORE_MIGRATING',
    });
    expect(world.writes).toEqual([]);
  });

  it('stale cache → the old copy answers moved → invalidate, one retry on the new shard', async () => {
    world.shardMap.set(201, { shard_id: 0, state: 'active', version: 3 });
    await shards.getDirectory().lookup(201); // cache now says shard 0
    world.shardMap.set(201, { shard_id: 1, state: 'active', version: 4 }); // the flip happened
    await fencedWrite(t201, 'stock_adjust', write);
    expect(world.rollbacks).toEqual([0]); // refused on shard 0 (fence moved), nothing written there
    expect(world.writes).toEqual([{ shard: 1, sql: 'INSERT INTO events (store_id) VALUES (?)' }]);
    expect(world.commits).toEqual([1]);
  });

  it('flag off: one statement on the primary pool, no transaction, no fence', async () => {
    config.SHARDING_ENABLED = false;
    await fencedWrite(t201, 'product_view', write);
    expect(world.log.map((l) => [l.shard, l.sql])).toEqual([[0, 'INSERT INTO events (store_id) VALUES (?)']]);
    expect(world.commits).toEqual([]);
  });
});

describe('marketplace reads (flag on): owned rows only', () => {
  it('search merges the shards by price and never returns the moved copy or an incoming copy', async () => {
    const rows = await catalog.searchMarketplace('lamp');
    expect(rows.map((r) => [r.id, r.store_id, r.price])).toEqual([
      [900, 201, '2.00'], // shard 1's row, not shard 0's moved copy at 1.00
      [10, 5, '5.00'],
      [70, 7, '7.00'], // once: from shard 0 (active), not from shard 1 (incoming)
    ]);
  });

  it('ES hydration asks every shard, keeps owned rows only, in the relevance order of the ES ids', async () => {
    expect((await catalog.hydrateMarketplace([900, 70])).map((r) => [r.id, r.price])).toEqual([
      [900, '2.00'],
      [70, '7.00'],
    ]);
    expect((await catalog.hydrateMarketplace([70, 900])).map((r) => r.id)).toEqual([70, 900]);
  });

  it('one shard down → 503, never a partial page', async () => {
    world.down.add(1);
    await expect(catalog.searchMarketplace('lamp')).rejects.toMatchObject({ code: 'SHARD_UNAVAILABLE' });
  });

  it('flag off: the T01 statement on the primary, unchanged', async () => {
    config.SHARDING_ENABLED = false;
    await catalog.searchMarketplace('lamp').catch(() => undefined);
    expect(world.log).toHaveLength(1);
    expect(world.log[0]?.sql).toMatch(
      /FROM products WHERE is_active = 1 AND title LIKE \? ORDER BY price LIMIT 24$/,
    );
  });
});

describe('owner lookups and write-through (flag on)', () => {
  it('a product id names its owner from the owning shard; a moved copy alone names nobody', async () => {
    expect(await shards.ownedAcrossShards<{ store_id: number }>(shards.PRODUCT_OWNER_OWNED, [900])).toEqual([
      { store_id: 201 },
    ]);
    world.products[1] = [];
    expect(await shards.ownedAcrossShards(shards.PRODUCT_OWNER_OWNED, [900])).toEqual([]);
  });

  it("the write-through and the store reads go to the store's shard", async () => {
    const p = (await shards.poolForStore(201)) as unknown as { shard: number };
    expect(p.shard).toBe(1);
    const q = (await shards.poolForStore(5)) as unknown as { shard: number };
    expect(q.shard).toBe(0);
  });

  it("the store's own reads keep going to the source while it is frozen (migrating)", async () => {
    world.shardMap.set(7, { shard_id: 0, state: 'migrating', version: 3 });
    expect(await shards.shardForRead(7)).toBe(0);
    await expect(shards.routeStore(7)).rejects.toMatchObject({ code: 'STORE_MIGRATING' });
  });
});

describe('admin GMV across shards (flag on, B8)', () => {
  it('owned stores only, inside [since, until]: no moved or incoming copy, no order after the end date', async () => {
    const { rows } = await shards.gmvAcrossShards('2026-08-14 00:00:00', '2026-09-12 23:59:59', 'USD');
    expect(rows).toEqual([{ d: '2026-09-10', orders: 2, gmv: '12.50' }]);
  });

  it("shard 0's part reads the replica behind the GTID guard (X2); shard 1 has no replica: its primary", async () => {
    const { shards: parts } = await shards.gmvAcrossShards(
      '2026-08-14 00:00:00',
      '2026-09-12 23:59:59',
      'USD',
    );
    expect(parts.map((p) => [p.shard, p.target, p.reason, p.waitMs])).toEqual([
      [0, 'replica', 'ok', 1.5],
      [1, 'primary', 'not_configured', undefined],
    ]);
    expect(parts.every((p) => typeof p.ms === 'number')).toBe(true);
    expect(world.replicaReads).toHaveLength(1);
    expect(world.log.filter((l) => l.sql.includes('SUM(o.total)')).map((l) => l.shard)).toEqual([0, 1]);
  });
});
