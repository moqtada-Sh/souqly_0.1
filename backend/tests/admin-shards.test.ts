// X1 shard map: GET /api/admin/shards (read-only) is the admin's alone, and /metrics carries the same placement.
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool } from '../src/db/pool.js';
import { closeRedis } from '../src/redis.js';
import { DEMO_SLUG, demoPassword, integrationReady } from './helpers.js';

const ready = await integrationReady('admin shards');
const app = createApp();
const login = async (email: string, admin = false) =>
  String(
    (
      await request(app)
        .post(admin ? '/api/auth/admin/login' : '/api/auth/login')
        .send({ ...(admin ? {} : { storeSlug: DEMO_SLUG }), email, password: demoPassword() })
        .expect(200)
    ).body.token,
  );

describe.skipIf(!ready)('admin shard map (read-only, admin only)', () => {
  afterAll(async () => {
    await closePool();
    await closeRedis();
  });

  it('without a token: 401', async () => {
    await request(app).get('/api/admin/shards').expect(401);
  });

  it('a merchant and a shopper get 403 FORBIDDEN_ROLE (no store data leaks to a tenant)', async () => {
    for (const email of ['merchant201@souqly.test', 'shopper2@demo.souqly.test']) {
      const r = await request(app)
        .get('/api/admin/shards')
        .set('Authorization', `Bearer ${await login(email)}`)
        .expect(403);
      expect(r.body.error.code).toBe('FORBIDDEN_ROLE');
      expect(r.body.stores).toBeUndefined();
    }
  });

  it('the admin sees every store once, on a shard of the directory, and each shard with its counts', async () => {
    const r = await request(app)
      .get('/api/admin/shards')
      .set('Authorization', `Bearer ${await login('admin@souqly.test', true)}`)
      .expect(200);
    const { shards, stores } = r.body as {
      shards: { shardId: number; reachable: boolean; stores: Record<string, number> }[];
      stores: { storeId: number; shardId: number }[];
    };
    expect(shards.map((s) => s.shardId)).toEqual([0, 1]);
    expect(shards[0]?.reachable).toBe(true);
    expect(new Set(stores.map((s) => s.storeId)).size).toBe(stores.length);
    expect(stores.some((s) => s.storeId === 201)).toBe(true);
    const placed = shards.reduce((n, s) => n + Object.values(s.stores).reduce((a, b) => a + b, 0), 0);
    expect(placed).toBe(stores.length);
    for (const s of stores) expect([0, 1]).toContain(s.shardId);
  });

  it('/metrics exposes the placement for the Grafana shard panels', async () => {
    const text = (await request(app).get('/metrics').expect(200)).text;
    expect(text).toMatch(/souqly_store_shard\{[^}]*store_id="201"[^}]*\} [01]/);
    expect(text).toMatch(/souqly_shard_stores\{[^}]*shard="0"[^}]*\} \d+/);
    expect(text).toMatch(/souqly_shard_reachable\{[^}]*shard="0"[^}]*\} 1/);
  });
});
