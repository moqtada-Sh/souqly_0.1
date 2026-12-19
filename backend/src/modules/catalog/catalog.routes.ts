import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ah } from '../../lib/asyncHandler.js';
import { AppError, notFound } from '../../lib/errors.js';
import { trustedStoreId, type StoreId } from '../../lib/tenant.js';
import * as search from './catalog.search.js';
import * as repo from './catalog.repo.js';

// Public storefront: no token. The store is named by its public slug and resolved on the server;
// its id (never a client-supplied id) scopes every product statement.

const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/, 'store slug');
const Id = z.coerce
  .number()
  .int()
  .positive()
  .max(2 ** 31);
const Cursor = z
  .string()
  .regex(/^\d{1,10}$/, 'cursor from a previous response')
  .transform(Number);
const Term = z.string().trim().min(2, 'at least 2 characters').max(64);

const ListQuery = z
  .object({
    category: z.string().trim().min(1).max(64).optional(),
    sort: z.enum(['newest', 'price_asc']).default('newest'),
    page: z.coerce.number().int().min(1).max(3).optional(),
    cursor: Cursor.optional(),
  })
  .refine((q) => q.page === undefined || (q.cursor === undefined && q.sort === 'newest' && !q.category), {
    message: 'page (1-3) is only for the default list; use cursor from nextCursor to go further',
    path: ['page'],
  });

interface PublicStore {
  id: StoreId;
  name: string;
  slug: string;
  currency: string;
}

async function storeFromSlug(req: Request): Promise<PublicStore> {
  const slug = Slug.parse(req.params.slug);
  const s = await repo.storeBySlug(slug);
  if (!s) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
  // Minted from our own lookup of the public slug, never from a client-supplied id.
  return { id: trustedStoreId(s.id), name: s.name, slug: s.slug, currency: s.currency };
}

const nextCursor = <T extends { id: number }>(rows: readonly T[], pageSize: number) =>
  rows.length === pageSize ? String(rows[rows.length - 1]?.id) : null;

/** X3: which engine answered (es | mysql | mysql-fallback), and the Elasticsearch time for Server-Timing. */
function searchHeaders(res: Response, found: search.SearchResult): void {
  res.setHeader('X-Search-Engine', found.engine);
  if (found.esMs !== null) res.locals.esMs = found.esMs;
}

export function catalogRouter(): Router {
  const r = Router();

  r.get(
    '/stores',
    ah(async (req, res) => {
      const { cursor } = z.object({ cursor: Cursor.optional() }).parse(req.query);
      const stores = await repo.listStores(cursor ?? 0);
      res.json({ stores, nextCursor: nextCursor(stores as { id: number }[], repo.STORES_PAGE_SIZE) });
    }),
  );

  r.get(
    '/stores/:slug',
    ah(async (req, res) => {
      res.json({ store: await storeFromSlug(req) });
    }),
  );

  r.get(
    '/stores/:slug/categories',
    ah(async (req, res) => {
      const store = await storeFromSlug(req);
      res.json({ categories: await repo.categories(store.id) });
    }),
  );

  r.get(
    '/stores/:slug/products',
    ah(async (req, res) => {
      const q = ListQuery.parse(req.query);
      const store = await storeFromSlug(req);
      const products = await repo.listProducts(store.id, q);
      res.json({
        products,
        sort: q.sort,
        category: q.category ?? null,
        nextCursor: nextCursor(products, repo.PAGE_SIZE),
      });
    }),
  );

  r.get(
    '/stores/:slug/products/:id',
    ah(async (req, res) => {
      const id = Id.parse(req.params.id);
      const store = await storeFromSlug(req);
      const product = await repo.productDetail(store.id, id);
      if (!product) throw notFound('Product');
      res.json({ product });
    }),
  );

  r.get(
    '/stores/:slug/search',
    ah(async (req, res) => {
      const { q } = z.object({ q: Term }).parse(req.query);
      const store = await storeFromSlug(req);
      const found = await search.searchInStore(store.id, q, req.log);
      searchHeaders(res, found);
      res.json({ query: q, products: found.rows });
    }),
  );

  r.get(
    '/search',
    ah(async (req, res) => {
      const { q } = z.object({ q: Term }).parse(req.query);
      const found = await search.searchMarketplace(q, req.log);
      searchHeaders(res, found);
      const hits = found.rows;
      const ids = [...new Set(hits.map((h) => h.store_id).filter((v): v is number => v !== undefined))];
      const stores = new Map((await repo.storesByIds(ids)).map((s) => [s.id as number, s]));
      res.json({
        query: q,
        products: hits.map(({ store_id, ...p }) => {
          const s = store_id === undefined ? undefined : stores.get(store_id);
          return { ...p, store: s ? { id: s.id, name: s.name, slug: s.slug, currency: s.currency } : null };
        }),
      });
    }),
  );

  return r;
}
