import { describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import {
  addDecimal,
  evaluateFence,
  FENCE_SQL,
  GMV_OWNED_SQL,
  mergeDailyGmv,
  poolFor,
  routeStore,
  shardForRead,
  storeOfSlug,
  scatterGather,
  ShardDirectory,
  StoreMovedError,
  type DirectoryRow,
} from '../src/db/shards.js';
import { beginTx } from '../src/db/tx.js';
import { ADMIN_DAILY_GMV_CURRENCY } from '../src/sql/admin.js';

// X1 sharding (db/shards.ts), driven with fakes: no database, no Redis.
function fakeDirectory(rows: DirectoryRow[], ttlMs = 5000) {
  let now = 0;
  const calls = { all: 0, one: 0 };
  const dir = new ShardDirectory(
    async () => (calls.all++, rows.map((r) => ({ ...r }))),
    async (id) => (calls.one++, rows.find((r) => r.store_id === id)),
    ttlMs,
    () => now,
  );
  return { dir, calls, tick: (ms: number) => (now += ms) };
}
const row = (store_id: number, shard_id: number, version = 1): DirectoryRow => ({
  store_id,
  shard_id,
  state: 'active',
  version,
});

describe('shard directory cache', () => {
  it('loads once, serves from memory within the TTL, reloads after it', async () => {
    const f = fakeDirectory([row(201, 0), row(7, 1)]);
    expect((await f.dir.lookup(201)).shardId).toBe(0);
    expect((await f.dir.lookup(7)).shardId).toBe(1);
    f.tick(4999);
    await f.dir.lookup(201);
    expect(f.calls.all).toBe(1);
    f.tick(1);
    await f.dir.lookup(201);
    expect(f.calls.all).toBe(2);
  });

  it('concurrent lookups share one load', async () => {
    const f = fakeDirectory([row(201, 0)]);
    await Promise.all([f.dir.lookup(201), f.dir.lookup(201), f.dir.lookup(201)]);
    expect(f.calls.all).toBe(1);
  });

  it('an invalidation message with a newer version forces a reload; an older one is ignored', async () => {
    const rows = [row(201, 0, 3)];
    const f = fakeDirectory(rows);
    await f.dir.lookup(201);
    expect(f.dir.onMessage(JSON.stringify({ storeId: 201, version: 2 }))).toBe(false);
    await f.dir.lookup(201);
    expect(f.calls.all).toBe(1);
    rows[0] = row(201, 1, 4);
    expect(f.dir.onMessage(JSON.stringify({ storeId: 201, version: 4 }))).toBe(true);
    expect((await f.dir.lookup(201)).shardId).toBe(1);
    expect(f.calls.all).toBe(2);
  });

  it('a malformed message still invalidates (never keeps a possibly stale map)', () => {
    const f = fakeDirectory([row(201, 0)]);
    expect(f.dir.onMessage('not json')).toBe(true);
  });

  it('a store the cached map does not know is read alone; an unknown store is 404', async () => {
    const rows = [row(201, 0)];
    const f = fakeDirectory(rows);
    await f.dir.lookup(201);
    rows.push(row(202, 1));
    expect((await f.dir.lookup(202)).shardId).toBe(1);
    expect(f.calls.one).toBe(1);
    await expect(f.dir.lookup(999)).rejects.toMatchObject({ status: 404, code: 'STORE_NOT_FOUND' });
  });
});

describe('fence', () => {
  it('only an active row lets the write through', () => {
    expect(() => evaluateFence(201, { state: 'active', version: 1, moved_to: null })).not.toThrow();
  });

  it('migrating, incoming and a missing row are 503 STORE_MIGRATING', () => {
    for (const r of [
      { state: 'migrating' as const, version: 2, moved_to: null },
      { state: 'incoming' as const, version: 1, moved_to: null },
      undefined,
    ]) {
      expect(() => evaluateFence(201, r)).toThrow(
        expect.objectContaining({ status: 503, code: 'STORE_MIGRATING' }),
      );
    }
  });

  it('moved names the new shard so the transaction is rerouted', () => {
    let err: unknown;
    try {
      evaluateFence(201, { state: 'moved', version: 3, moved_to: 1 });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(StoreMovedError);
    expect(err).toMatchObject({ storeId: 201, movedTo: 1, code: 'STORE_MOVED' });
  });

  it('the fence statement is a shared lock on the store row', () => {
    expect(FENCE_SQL).toMatch(/WHERE store_id = \? FOR SHARE$/);
  });
});

// these describe the flag-off behaviour; with SHARDING_ENABLED=true the flag-on suites cover routing
describe.skipIf(config.SHARDING_ENABLED)('routing with the flag off', () => {
  it('SHARDING_ENABLED is false by default and every store goes to shard 0 without any read', async () => {
    expect(config.SHARDING_ENABLED).toBe(false);
    expect(await routeStore(201)).toBe(0);
    expect(await routeStore(123456)).toBe(0);
  });

  it('reads: no shard is resolved, so tenant contexts carry no shardId and use the primary pools', async () => {
    expect(await shardForRead(201)).toBeUndefined();
  });

  it('login and register: no slug lookup, the old single-database path', async () => {
    expect(await storeOfSlug('any-store')).toBeUndefined();
  });

  it('a shard that is not configured is refused (no silent fallback to the primary)', () => {
    // shard 2 never exists; shard 1 depends on DB_SHARD1_PORT in backend/.env (set since the X1 install)
    expect(() => poolFor({ shardId: 2 })).toThrow(expect.objectContaining({ code: 'SHARD_NOT_CONFIGURED' }));
  });
});

describe('GMV scatter-gather', () => {
  it('adds DECIMAL strings exactly', () => {
    expect(addDecimal('0.10', '0.20')).toBe('0.30');
    expect(addDecimal('12345678901234.99', '0.01')).toBe('12345678901235.00');
    expect(addDecimal('5', '2.5')).toBe('7.5');
    expect(addDecimal('-1.25', '1.00')).toBe('-0.25');
  });

  it('merges days across shards, sums orders and gmv, keeps day order', () => {
    const merged = mergeDailyGmv([
      [
        { d: '2026-09-01', orders: 2, gmv: '10.50' },
        { d: '2026-09-03', orders: 1, gmv: '1.00' },
      ],
      [
        { d: '2026-09-02', orders: 4, gmv: '7.25' },
        { d: '2026-09-01', orders: 1, gmv: '0.50' },
      ],
    ]);
    expect(merged).toEqual([
      { d: '2026-09-01', orders: 3, gmv: '11.00' },
      { d: '2026-09-02', orders: 4, gmv: '7.25' },
      { d: '2026-09-03', orders: 1, gmv: '1.00' },
    ]);
  });

  it('runs every shard and keeps shard order', async () => {
    const out = await scatterGather([0, 1], async (s) => s * 10);
    expect(out).toEqual([
      { shardId: 0, result: 0 },
      { shardId: 1, result: 10 },
    ]);
  });

  it('one shard down → 503 naming it, never a partial total', async () => {
    await expect(
      scatterGather([0, 1], async (s) => {
        if (s === 1) throw new Error('connect ECONNREFUSED');
        return [];
      }),
    ).rejects.toMatchObject({ status: 503, code: 'SHARD_UNAVAILABLE', details: { shard: 1 } });
  });

  it('each shard counts only the stores it owns (fence active), so a moved store is never counted twice', () => {
    expect(GMV_OWNED_SQL).toContain(
      "JOIN store_shard_state f ON f.store_id = s.id AND f.state IN ('active','migrating')",
    );
    expect(GMV_OWNED_SQL).toMatch(/^SELECT \/\*\+ MAX_EXECUTION_TIME\(\d+\) \*\//);
  });
});

describe('fence in the BEGIN round trip (checkout)', () => {
  function fakeConn(fenceRow?: Record<string, unknown>) {
    const sent: { sql: string; params?: unknown }[] = [];
    let begins = 0;
    const conn = {
      query: async (sql: string, params?: unknown) => {
        sent.push({ sql, params });
        return [sql.includes('FOR SHARE') ? [{}, {}, fenceRow ? [fenceRow] : []] : [{}], []];
      },
      beginTransaction: async () => {
        begins++;
      },
    };
    return { conn: conn as unknown as Parameters<typeof beginTx>[0], sent, begins: () => begins };
  }

  it('flag off (no store): exactly the old statements', async () => {
    const f = fakeConn();
    await beginTx(f.conn, 'READ COMMITTED', true, undefined);
    expect(f.sent.map((s) => s.sql)).toEqual([
      'SET TRANSACTION ISOLATION LEVEL READ COMMITTED; START TRANSACTION',
    ]);
  });

  it('batch + fence: one round trip, fence after START TRANSACTION, active passes', async () => {
    const f = fakeConn({ state: 'active', version: 1, moved_to: null });
    await beginTx(f.conn, 'READ COMMITTED', true, 201);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]?.sql).toBe(
      `SET TRANSACTION ISOLATION LEVEL READ COMMITTED; START TRANSACTION; ${FENCE_SQL}`,
    );
    expect(f.sent[0]?.params).toEqual([201]);
  });

  it('batch + fence: migrating or missing row refuses before any write', async () => {
    await expect(
      beginTx(fakeConn({ state: 'migrating', version: 2, moved_to: null }).conn, 'READ COMMITTED', true, 201),
    ).rejects.toMatchObject({ code: 'STORE_MIGRATING' });
    await expect(beginTx(fakeConn().conn, 'READ COMMITTED', true, 201)).rejects.toMatchObject({
      code: 'STORE_MIGRATING',
    });
  });

  it('non-batch + fence: BEGIN, then the fence', async () => {
    const f = fakeConn();
    const conn = {
      ...f.conn,
      query: async (sql: string, params?: unknown) => {
        f.sent.push({ sql, params });
        return [sql === FENCE_SQL ? [{ state: 'active', version: 1, moved_to: null }] : [], []];
      },
    } as unknown as Parameters<typeof beginTx>[0];
    await beginTx(conn, 'READ COMMITTED', false, 201);
    expect(f.sent.map((s) => s.sql)).toEqual(['SET TRANSACTION ISOLATION LEVEL READ COMMITTED', FENCE_SQL]);
    expect(f.begins()).toBe(1);
  });
});

describe('B8: the GMV report window has an upper bound', () => {
  const placeholders = (sql: string) => (sql.match(/\?/g) ?? []).length;
  it('primary/replica statement: since <= created_at <= until, then the currency (3 placeholders)', () => {
    expect(ADMIN_DAILY_GMV_CURRENCY).toContain(
      'o.created_at >= ? AND o.created_at <= ? WHERE s.currency = ?',
    );
    expect(placeholders(ADMIN_DAILY_GMV_CURRENCY)).toBe(3);
  });
  it('scatter-gather statement: the same window and argument order', () => {
    expect(GMV_OWNED_SQL).toContain('o.created_at >= ? AND o.created_at <= ? WHERE s.currency = ?');
    expect(placeholders(GMV_OWNED_SQL)).toBe(3);
  });
});
