// X3: search through Elasticsearch, with MySQL returning the rows and the T01 LIKE statement as the fallback.
// Elasticsearch is a stubbed fetch here (what it ranks, how it fails); MySQL is the real database (read-only).
import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

process.env.SEARCH_ENGINE = 'es';
process.env.ES_PASSWORD = 'test-only';
process.env.ES_URL = 'http://es.test:9200';

const { createApp } = await import('../src/app.js');
const { closePool, getPool } = await import('../src/db/pool.js');
const { resetBreaker } = await import('../src/search/es.js');
const { DEMO_SLUG, integrationReady } = await import('./helpers.js');

const ready = await integrationReady('search-es');

type EsBody = { query?: { bool?: { filter?: unknown[] } } } & Record<string, unknown>;
type EsCall = { url: string; body: EsBody | undefined };
/** xs[i], or a clear failure (no non-null assertions). */
function at<T>(xs: T[], i: number): T {
  const v = xs[i];
  if (v === undefined) throw new Error(`no element ${i}`);
  return v;
}
let calls: EsCall[] = [];
/** ES stub: `rank` answers searches; log writes always succeed. */
function stubEs(rank: (body: EsBody | undefined) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', async (url: string, init: { body?: string }) => {
    const body = init.body ? (JSON.parse(init.body) as EsBody) : undefined;
    calls.push({ url, body });
    if (url.includes('/search-logs-')) return new Response('{"result":"created"}', { status: 201 });
    return rank(body);
  });
}
const hits = (ids: number[]) =>
  new Response(JSON.stringify({ took: 3, hits: { hits: ids.map((id) => ({ _id: String(id) })) } }), { status: 200 });
const searches = () => calls.filter((c) => c.url.endsWith('/products/_search'));

describe.skipIf(!ready)('X3 search via Elasticsearch, MySQL rows, LIKE fallback', () => {
  const app = createApp();
  let storeId = 0;
  let mine: { id: number; title: string }[] = [];
  let foreignId = 0;

  beforeAll(async () => {
    const [[s]] = await getPool().query<RowDataPacket[]>('SELECT id FROM stores WHERE slug = ?', [DEMO_SLUG]);
    storeId = Number(s?.id);
    const [p] = await getPool().query<RowDataPacket[]>(
      'SELECT id, title FROM products WHERE store_id = ? AND is_active = 1 ORDER BY id LIMIT 3',
      [storeId],
    );
    mine = p.map((r) => ({ id: Number(r.id), title: String(r.title) }));
    const [[f]] = await getPool().query<RowDataPacket[]>('SELECT id FROM products WHERE store_id = 1 AND is_active = 1 LIMIT 1');
    foreignId = Number(f?.id);
  });
  afterEach(() => {
    calls = [];
    resetBreaker();
    vi.unstubAllGlobals();
  });
  afterAll(async () => {
    await closePool();
  });

  it('in-store: ES ranks, MySQL returns the rows in ES order; store filter comes from the slug, not the query', async () => {
    const order = [at(mine, 2).id, at(mine, 0).id, at(mine, 1).id];
    stubEs(() => hits(order));
    const res = await request(app).get(`/api/stores/${DEMO_SLUG}/search`).query({ q: 'demo', store_id: 1 });
    expect(res.status).toBe(200);
    expect(res.headers['x-search-engine']).toBe('es');
    expect(res.headers['server-timing']).toMatch(/es;dur=/);
    expect(res.body.products.map((p: { id: number }) => p.id)).toEqual(order);
    const filters = at(searches(), 0).body?.query?.bool?.filter;
    expect(filters).toContainEqual({ term: { store_id: storeId } });
    expect(filters).not.toContainEqual({ term: { store_id: 1 } });
  });

  it("in-store: an id of another store from ES is dropped by MySQL's store predicate", async () => {
    stubEs(() => hits([foreignId, at(mine, 0).id]));
    const res = await request(app).get(`/api/stores/${DEMO_SLUG}/search`).query({ q: 'demo' });
    expect(res.body.products.map((p: { id: number }) => p.id)).toEqual([at(mine, 0).id]);
  });

  it('ES error: same answer from the T01 LIKE statement, marked mysql-fallback', async () => {
    const term = at(at(mine, 0).title.split(' '), 1).toLowerCase();
    stubEs(() => new Response('boom', { status: 500 }));
    const res = await request(app).get(`/api/stores/${DEMO_SLUG}/search`).query({ q: term });
    expect(res.status).toBe(200);
    expect(res.headers['x-search-engine']).toBe('mysql-fallback');
    const [like] = await getPool().query<RowDataPacket[]>(
      'SELECT id FROM products WHERE store_id = ? AND is_active = 1 AND title LIKE ? ORDER BY title LIMIT 24',
      [storeId, `%${term}%`],
    );
    expect(res.body.products.map((p: { id: number }) => p.id)).toEqual(like.map((r) => Number(r.id)));
  });

  it('ES timeout: fallback, and after 3 failures the breaker skips ES entirely', async () => {
    stubEs(() => {
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    });
    for (let i = 0; i < 3; i++) {
      const r = await request(app).get('/api/search').query({ q: 'mat' });
      expect(r.headers['x-search-engine']).toBe('mysql-fallback');
    }
    expect(searches()).toHaveLength(3);
    const r = await request(app).get('/api/search').query({ q: 'mat' });
    expect(r.headers['x-search-engine']).toBe('mysql-fallback');
    expect(searches()).toHaveLength(3); // breaker open: no 4th call
  });

  it('inactive or deleted product: dropped by MySQL even if ES returns it, and never matched by the LIKE fallback', async () => {
    const [[off]] = await getPool().query<RowDataPacket[]>(
      'SELECT id, title FROM products WHERE store_id = ? AND is_active = 0 ORDER BY id LIMIT 1',
      [storeId],
    );
    expect(off).toBeDefined(); // the demo store keeps one inactive product (DEMO-0011)
    const inactive = Number(off?.id);
    const deleted = 900_000_000_000; // no such row: an id ES still had after a delete
    stubEs(() => hits([inactive, deleted, at(mine, 0).id]));
    const inStore = await request(app).get(`/api/stores/${DEMO_SLUG}/search`).query({ q: 'demo' });
    expect(inStore.headers['x-search-engine']).toBe('es');
    expect(inStore.body.products.map((p: { id: number }) => p.id)).toEqual([at(mine, 0).id]);
    const market = await request(app).get('/api/search').query({ q: 'demo' });
    expect(market.body.products.map((p: { id: number }) => p.id)).toEqual([at(mine, 0).id]);
    // fallback: the inactive product's own title does not bring it back
    stubEs(() => new Response('boom', { status: 500 }));
    const fb = await request(app).get(`/api/stores/${DEMO_SLUG}/search`).query({ q: String(off?.title) });
    expect(fb.headers['x-search-engine']).toBe('mysql-fallback');
    expect(fb.body.products.map((p: { id: number }) => p.id)).not.toContain(inactive);
  });

  it('marketplace: no store filter (public catalog), active products only, store card attached', async () => {
    stubEs(() => hits([at(mine, 0).id, foreignId]));
    const res = await request(app).get('/api/search').query({ q: 'demo' });
    expect(res.headers['x-search-engine']).toBe('es');
    const filters = at(searches(), 0).body?.query?.bool?.filter;
    expect(filters).toEqual([{ term: { is_active: true } }]);
    expect(res.body.products.map((p: { id: number }) => p.id)).toEqual([at(mine, 0).id, foreignId]);
    expect(res.body.products[0].store.slug).toBe(DEMO_SLUG);
  });

  it('every search is logged to search-logs-* with the engine that answered', async () => {
    stubEs(() => hits([at(mine, 0).id]));
    await request(app).get(`/api/stores/${DEMO_SLUG}/search`).query({ q: 'demo' });
    await new Promise((r) => setTimeout(r, 20));
    const log = calls.find((c) => c.url.includes('/search-logs-'));
    expect(log?.body).toMatchObject({ scope: 'store', store_id: storeId, q: 'demo', engine: 'es', results: 1 });
  });
});
