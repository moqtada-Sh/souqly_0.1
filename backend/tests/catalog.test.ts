import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool, getPool } from '../src/db/pool.js';
import { containsPattern } from '../src/modules/catalog/catalog.repo.js';
import { DEMO_SLUG, integrationReady } from './helpers.js';

const ready = await integrationReady('catalog');
afterAll(closePool);
const app = createApp();

describe('containsPattern (offline)', () => {
  it('escapes LIKE wildcards', () => {
    expect(containsPattern('50%')).toBe('%50\\%%');
    expect(containsPattern('a_b\\c')).toBe('%a\\_b\\\\c%');
  });
});

interface Card {
  id: number;
  title: string;
  price: string;
  category: string;
}

describe.skipIf(!ready)('catalog (demo store + one real store, read-only)', () => {
  let big = ''; // slug of the store with the most products (several pages)

  beforeAll(async () => {
    const [rows] = await getPool().query<RowDataPacket[]>('SELECT s.slug FROM stores s WHERE s.id = 1');
    big = String(rows[0]?.slug);
  });

  it('GET /api/stores lists stores with a keyset cursor', async () => {
    const a = await request(app).get('/api/stores').expect(200);
    expect(a.body.stores).toHaveLength(24);
    // store cards: active product count + up to 4 newest active products, public columns only
    const s0 = a.body.stores[0];
    expect(s0.products).toBeGreaterThan(0);
    expect(s0.preview.length).toBeGreaterThan(0);
    expect(s0.preview.length).toBeLessThanOrEqual(4);
    expect(Object.keys(s0.preview[0]).sort()).toEqual(['category', 'id', 'title']);
    expect(s0).not.toHaveProperty('tenant_id');
    const b = await request(app).get(`/api/stores?cursor=${a.body.nextCursor}`).expect(200);
    expect(b.body.stores[0].id).toBeGreaterThan(a.body.stores[23].id);
  });

  it('GET /api/stores/:slug returns the public store (no tenant id) + Server-Timing', async () => {
    const r = await request(app).get(`/api/stores/${DEMO_SLUG}`).expect(200);
    expect(r.body.store).toMatchObject({ slug: DEMO_SLUG, id: 201 });
    expect(r.body.store.tenant_id).toBeUndefined();
    expect(r.headers['server-timing']).toMatch(
      /^db;dur=[\d.]+;desc="1 queries", app;dur=[\d.]+, total;dur=[\d.]+$/,
    );
    expect(r.headers['x-response-time']).toMatch(/^[\d.]+ms$/);
  });

  it('gzip for JSON over 1 KB, timing headers kept; small bodies stay plain', async () => {
    const big = await request(app).get('/api/stores').set('Accept-Encoding', 'gzip').expect(200);
    expect(big.headers['content-encoding']).toBe('gzip');
    expect(big.headers.vary).toMatch(/Accept-Encoding/);
    expect(big.body.stores).toHaveLength(24); // supertest decompresses
    expect(big.headers['server-timing']).toMatch(/^db;dur=[\d.]+;desc="\d+ queries", app;dur=[\d.]+, total;dur=[\d.]+$/);
    expect(big.headers['x-response-time']).toMatch(/^[\d.]+ms$/);
    const small = await request(app).get(`/api/stores/${DEMO_SLUG}`).set('Accept-Encoding', 'gzip').expect(200);
    expect(small.headers['content-encoding']).toBeUndefined(); // ~100 bytes, under the 1 KB threshold
    const plain = await request(app).get('/api/stores').set('Accept-Encoding', 'identity').expect(200);
    expect(plain.headers['content-encoding']).toBeUndefined();
  });

  it('unknown store → 404 STORE_NOT_FOUND; bad slug → 400', async () => {
    const r = await request(app).get('/api/stores/no-such-store-xyz/products').expect(404);
    expect(r.body.error.code).toBe('STORE_NOT_FOUND');
    await request(app).get('/api/stores/Bad_Slug!/products').expect(400);
  });

  it('demo store: active products only, categories, one page', async () => {
    const r = await request(app).get(`/api/stores/${DEMO_SLUG}/products`).expect(200);
    const titles = (r.body.products as Card[]).length;
    expect(titles).toBe(11); // 12 DEMO products, DEMO-0011 inactive
    expect(r.body.nextCursor).toBeNull();
    const c = await request(app).get(`/api/stores/${DEMO_SLUG}/categories`).expect(200);
    const sum = (c.body.categories as { products: number }[]).reduce((n, x) => n + x.products, 0);
    expect(sum).toBe(11);
  });

  it('page 2 (T01 OFFSET) == the keyset page after page 1 (stable order with ties)', async () => {
    const p1 = await request(app).get(`/api/stores/${big}/products`).expect(200);
    expect(p1.body.products).toHaveLength(24);
    const viaCursor = await request(app)
      .get(`/api/stores/${big}/products?cursor=${p1.body.nextCursor}`)
      .expect(200);
    const viaPage = await request(app).get(`/api/stores/${big}/products?page=2`).expect(200);
    const ids = (b: { products: Card[] }) => b.products.map((p) => p.id);
    expect(ids(viaCursor.body)).toEqual(ids(viaPage.body));
    expect(ids(viaCursor.body).filter((id) => ids(p1.body).includes(id))).toEqual([]);
  });

  it('price_asc + category: sorted by price, cursor continues without overlap', async () => {
    const cats = await request(app).get(`/api/stores/${big}/categories`).expect(200);
    const top = (cats.body.categories as { category: string; products: number }[]).sort(
      (a, b) => b.products - a.products,
    )[0];
    expect(top?.products).toBeGreaterThan(24);
    const q = `sort=price_asc&category=${encodeURIComponent(String(top?.category))}`;
    const a = await request(app).get(`/api/stores/${big}/products?${q}`).expect(200);
    const b = await request(app)
      .get(`/api/stores/${big}/products?${q}&cursor=${a.body.nextCursor}`)
      .expect(200);
    const all = [...(a.body.products as Card[]), ...(b.body.products as Card[])];
    const prices = all.map((p) => Number(p.price));
    expect(prices).toEqual([...prices].sort((x, y) => x - y));
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    expect(all.every((p) => p.category === top?.category)).toBe(true);
  });

  it('page is only for the default list and only 1-3', async () => {
    await request(app).get(`/api/stores/${DEMO_SLUG}/products?page=4`).expect(400);
    await request(app).get(`/api/stores/${DEMO_SLUG}/products?page=2&sort=price_asc`).expect(400);
  });

  it('product detail: active product 200, inactive or other store 404', async () => {
    const [rows] = await getPool().query<RowDataPacket[]>(
      "SELECT id, sku FROM products WHERE store_id = 201 AND sku IN ('DEMO-0001','DEMO-0011') ORDER BY sku",
    );
    const [p1, p11] = rows as { id: number }[];
    const ok = await request(app).get(`/api/stores/${DEMO_SLUG}/products/${p1?.id}`).expect(200);
    expect(ok.body.product).toMatchObject({ sku: 'DEMO-0001', price: '18.50', slug: DEMO_SLUG });
    await request(app).get(`/api/stores/${DEMO_SLUG}/products/${p11?.id}`).expect(404);
    await request(app).get(`/api/stores/${big}/products/${p1?.id}`).expect(404);
  });

  it('search in store matches titles; LIKE wildcards are literal', async () => {
    const list = await request(app).get(`/api/stores/${DEMO_SLUG}/products`).expect(200);
    const word = String((list.body.products as Card[])[0]?.title.split(' ')[0]);
    const hit = await request(app)
      .get(`/api/stores/${DEMO_SLUG}/search?q=${encodeURIComponent(word)}`)
      .expect(200);
    expect((hit.body.products as Card[]).length).toBeGreaterThan(0);
    const wild = await request(app).get(`/api/stores/${DEMO_SLUG}/search?q=%25%25`).expect(200);
    expect(wild.body.products).toEqual([]);
    await request(app).get(`/api/stores/${DEMO_SLUG}/search?q=a`).expect(400);
  });

  it('marketplace search returns hits with their store', async () => {
    const list = await request(app).get(`/api/stores/${big}/products`).expect(200);
    const word = String((list.body.products as Card[])[0]?.title.split(' ')[0]);
    const r = await request(app)
      .get(`/api/search?q=${encodeURIComponent(word)}`)
      .expect(200);
    expect(r.body.products.length).toBeGreaterThan(0);
    for (const p of r.body.products) {
      expect(p.store).toMatchObject({ id: expect.any(Number), slug: expect.any(String), currency: expect.stringMatching(/^[A-Z]{3}$/) });
      expect(Object.keys(p.store).sort()).toEqual(['currency', 'id', 'name', 'slug']);
      expect(Object.keys(p).sort()).toEqual(['category', 'id', 'price', 'store', 'title']);
      expect(p.store_id).toBeUndefined();
    }
  });
});
