import type { RowDataPacket } from 'mysql2/promise';
import { getPool } from '../../db/pool.js';
import type { StoreId } from '../../lib/tenant.js';
import * as SQL from '../../sql/catalog.js';
import * as SEARCH_SQL from '../../sql/search.js';
import { config } from '../../config.js';
import {
  HYDRATE_MARKETPLACE_OWNED,
  mergeByPrice,
  ownedAcrossShards,
  poolForStore,
  SEARCH_MARKETPLACE_OWNED,
} from '../../db/shards.js';

export const PAGE_SIZE = 24;
export const STORES_PAGE_SIZE = 24;

export interface StoreRow extends RowDataPacket {
  id: number;
  tenant_id: number;
  name: string;
  slug: string;
  currency: string;
}

export interface ProductCard {
  id: number;
  sku: string;
  title: string;
  category: string;
  price: string;
  stock_qty: number;
}
type ProductCardRow = ProductCard & RowDataPacket;

export interface ProductDetailRow extends RowDataPacket {
  id: number;
  sku: string;
  title: string;
  category: string;
  price: string;
  stock_qty: number;
  store_name: string;
  slug: string;
}

export interface SearchHitRow extends RowDataPacket {
  id: number;
  store_id?: number;
  title: string;
  /** marketplace search only */
  category?: string;
  price: string;
}

export type Sort = 'newest' | 'price_asc';

export interface ListQuery {
  category?: string;
  sort: Sort;
  /** 1-3 (T01 OFFSET shape); only for the default list (newest, no category). */
  page?: number;
  /** Last product id of the previous page (keyset). */
  cursor?: number;
}

export interface StorePreview {
  id: number;
  category: string;
  title: string;
}

/**
 * A page of stores for the marketplace home, each with its active product count and its 4 newest active
 * products (for the store cards' product tiles). Two statements for the whole page, run in parallel, keyed by
 * the page's own store ids: no per-store round trips.
 */
export async function listStores(afterId: number): Promise<RowDataPacket[]> {
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(SQL.STORE_LIST, [afterId, STORES_PAGE_SIZE]);
  if (rows.length === 0) return rows;
  const ids = rows.map((r) => Number(r.id));
  const [[counts], [previews]] = await Promise.all([
    pool.query<RowDataPacket[]>(SQL.STORE_PRODUCT_COUNTS, [ids]),
    pool.query<RowDataPacket[]>(SQL.STORE_PREVIEWS, [ids]),
  ]);
  const count = new Map(counts.map((c) => [Number(c.store_id), Number(c.products)]));
  const preview = new Map<number, StorePreview[]>();
  for (const p of previews) {
    const list = preview.get(Number(p.store_id)) ?? [];
    list.push({ id: Number(p.id), category: String(p.category), title: String(p.title) });
    preview.set(Number(p.store_id), list);
  }
  return rows.map((r) => ({
    ...r,
    products: count.get(Number(r.id)) ?? 0,
    preview: preview.get(Number(r.id)) ?? [],
  })) as RowDataPacket[];
}

/** T01 store_page. The slug is public; the id it yields is what the storefront queries use. */
export async function storeBySlug(slug: string): Promise<StoreRow | undefined> {
  const [rows] = await getPool().query<StoreRow[]>(SQL.STORE_PAGE, [slug]);
  return rows[0];
}

export async function storesByIds(ids: number[]): Promise<RowDataPacket[]> {
  if (ids.length === 0) return [];
  const [rows] = await getPool().query<RowDataPacket[]>(SQL.STORES_BY_IDS, [ids]);
  return rows;
}

export async function categories(storeId: StoreId): Promise<RowDataPacket[]> {
  const [rows] = await (await poolForStore(storeId)).query<RowDataPacket[]>(SQL.STORE_CATEGORIES, [storeId]);
  return rows;
}

/**
 * One page of the store's active products. Picks the statement for (sort, category, page/cursor);
 * the first page of the two T01 lists runs the T01 statement itself.
 */
export async function listProducts(storeId: StoreId, q: ListQuery): Promise<ProductCard[]> {
  const pool = await poolForStore(storeId);
  let sql: string;
  let args: unknown[];
  const c = q.category;
  if (q.cursor !== undefined) {
    if (q.sort === 'newest') {
      [sql, args] = c
        ? [SQL.CATEGORY_NEWEST_AFTER, [storeId, c, storeId, q.cursor]]
        : [SQL.STORE_PRODUCTS_AFTER, [storeId, storeId, q.cursor]];
    } else {
      [sql, args] = c
        ? [SQL.CATEGORY_PRODUCTS_AFTER, [storeId, c, storeId, q.cursor]]
        : [SQL.STORE_CHEAPEST_AFTER, [storeId, storeId, q.cursor]];
    }
  } else if (q.sort === 'newest') {
    [sql, args] = c
      ? [SQL.CATEGORY_NEWEST, [storeId, c]]
      : [SQL.STORE_PRODUCTS, [storeId, ((q.page ?? 1) - 1) * PAGE_SIZE]];
  } else {
    [sql, args] = c ? [SQL.CATEGORY_PRODUCTS, [storeId, c]] : [SQL.STORE_CHEAPEST, [storeId]];
  }
  const [rows] = await pool.query<ProductCardRow[]>(sql, args);
  // T01 category_products does not select the category (the caller filtered on it): fill it in.
  return c ? rows.map((r) => ({ ...r, category: c })) : rows;
}

export async function productDetail(
  storeId: StoreId,
  productId: number,
): Promise<ProductDetailRow | undefined> {
  const [rows] = await (
    await poolForStore(storeId)
  ).query<ProductDetailRow[]>(SQL.PRODUCT_DETAIL, [storeId, productId]);
  return rows[0];
}

/** `%term%` with LIKE wildcards in the term escaped (a shopper typing "50%" means the text "50%"). */
export function containsPattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

export async function searchInStore(storeId: StoreId, term: string): Promise<SearchHitRow[]> {
  const [rows] = await (
    await poolForStore(storeId)
  ).query<SearchHitRow[]>(SQL.SEARCH_IN_STORE, [storeId, containsPattern(term)]);
  return rows;
}

export async function searchMarketplace(term: string): Promise<SearchHitRow[]> {
  if (config.SHARDING_ENABLED) {
    // X1: every shard answers for the stores it owns (never a moved copy), merged by price
    return mergeByPrice(
      await ownedAcrossShards<SearchHitRow>(SEARCH_MARKETPLACE_OWNED, [containsPattern(term)]),
    );
  }
  const [rows] = await getPool().query<SearchHitRow[]>(SQL.SEARCH_MARKETPLACE, [containsPattern(term)]);
  return rows;
}

// ---- X3: rows for the ids Elasticsearch ranked (SQL in src/sql/search.ts) ----

/** Put rows back in the order of `ids` (Elasticsearch's ranking); ids MySQL did not return are dropped. */
function inOrder<T extends { id: number }>(ids: number[], rows: T[]): T[] {
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return ids.map((id) => byId.get(id)).filter((r): r is T => r !== undefined);
}

export async function hydrateInStore(storeId: StoreId, ids: number[]): Promise<SearchHitRow[]> {
  if (ids.length === 0) return [];
  const [rows] = await (
    await poolForStore(storeId)
  ).query<SearchHitRow[]>(SEARCH_SQL.SEARCH_HYDRATE_IN_STORE, [storeId, ids]);
  return inOrder(ids, rows);
}

export async function hydrateMarketplace(ids: number[]): Promise<SearchHitRow[]> {
  if (ids.length === 0) return [];
  if (config.SHARDING_ENABLED) {
    // X1: the ES ids hydrated on every shard, each returning only rows of stores it owns
    // in Elasticsearch's relevance order, as on the flag-off path
    return inOrder(ids, await ownedAcrossShards<SearchHitRow>(HYDRATE_MARKETPLACE_OWNED, [ids]));
  }
  const [rows] = await getPool().query<SearchHitRow[]>(SEARCH_SQL.SEARCH_HYDRATE_MARKETPLACE, [ids]);
  return inOrder(ids, rows);
}
