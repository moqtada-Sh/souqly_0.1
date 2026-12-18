import { infiniteQueryOptions, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CategoryCount, GlobalSearch, ProductDetail, ProductSort, ProductsPage, StoreCard, StoreSearch, StoreSummary, StoresPage } from './types';

export interface ListParams {
  sort: ProductSort;
  category: string | null;
}
/** One page request of a store's product list: `page` 1–3 on the default list (the T01 shape), cursor after. */
export type PageParam = { page: number } | { cursor: string };

export const catalogKeys = {
  stores: ['catalog', 'stores'] as const,
  store: (slug: string) => ['catalog', 'store', slug] as const,
  categories: (slug: string) => ['catalog', 'store', slug, 'categories'] as const,
  storeProducts: (slug: string, page = 1) => ['catalog', 'store', slug, 'products', { page }] as const,
  list: (slug: string, p: ListParams) => ['catalog', 'store', slug, 'list', p] as const,
  product: (slug: string, id: number) => ['catalog', 'store', slug, 'product', id] as const,
  rail: (slug: string, category: string) => ['catalog', 'store', slug, 'rail', category] as const,
  storeSearch: (slug: string, q: string) => ['catalog', 'store', slug, 'search', q] as const,
  search: (q: string) => ['catalog', 'search', q] as const,
};

export const STALE = 5 * 60_000;

export const listStores = (cursor: string | null, signal?: AbortSignal) =>
  api<StoresPage>('/stores', { query: { cursor }, signal });

export const getStore = (slug: string, signal?: AbortSignal) =>
  api<{ store: StoreSummary }>(`/stores/${encodeURIComponent(slug)}`, { signal });

export const getCategories = (slug: string, signal?: AbortSignal) =>
  api<{ categories: CategoryCount[] }>(`/stores/${encodeURIComponent(slug)}/categories`, { signal });

export const storeProducts = (slug: string, page: number, signal?: AbortSignal) =>
  api<ProductsPage>(`/stores/${encodeURIComponent(slug)}/products`, { query: { page }, signal });

const isDefault = (p: ListParams) => p.sort === 'newest' && !p.category;

export const listProducts = (slug: string, p: ListParams, param: PageParam, signal?: AbortSignal) =>
  api<ProductsPage>(`/stores/${encodeURIComponent(slug)}/products`, {
    query: {
      sort: p.sort === 'newest' ? undefined : p.sort,
      category: p.category,
      ...('page' in param ? { page: isDefault(p) ? param.page : undefined } : { cursor: param.cursor }),
    },
    signal,
  });

/** Next request after `last`: pages 2 and 3 by number on the default list (same statement as T01), then the cursor. */
export function nextParam(p: ListParams, last: ProductsPage, prev: PageParam): PageParam | undefined {
  if (!last.nextCursor) return undefined;
  if (isDefault(p) && 'page' in prev && prev.page < 3) return { page: prev.page + 1 };
  return { cursor: last.nextCursor };
}

export const getProduct = (slug: string, id: number, signal?: AbortSignal) =>
  api<{ product: ProductDetail }>(`/stores/${encodeURIComponent(slug)}/products/${id}`, { signal });

export const categoryProducts = (slug: string, category: string, signal?: AbortSignal) =>
  api<ProductsPage>(`/stores/${encodeURIComponent(slug)}/products`, { query: { category }, signal });

export const searchStore = (slug: string, q: string, signal?: AbortSignal) =>
  api<StoreSearch>(`/stores/${encodeURIComponent(slug)}/search`, { query: { q }, signal });

export const searchAll = (q: string, signal?: AbortSignal) => api<GlobalSearch>('/search', { query: { q }, signal });

export const DEFAULT_LIST: ListParams = { sort: 'newest', category: null };

/** The store page's product list (shared by the page and the hover prefetch, so both hit one cache entry). */
export const listOptions = (slug: string, p: ListParams) =>
  infiniteQueryOptions({
    queryKey: catalogKeys.list(slug, p),
    queryFn: ({ pageParam, signal }) => listProducts(slug, p, pageParam, signal),
    initialPageParam: { page: 1 } as PageParam,
    getNextPageParam: (last, _all, prev) => nextParam(p, last, prev),
    staleTime: STALE,
  });

/** Hover/focus on a store card: seed the store header from the card and fetch the first products page. */
export function prefetchStore(qc: QueryClient, s: StoreCard | StoreSummary) {
  if (!qc.getQueryData(catalogKeys.store(s.slug)))
    qc.setQueryData(catalogKeys.store(s.slug), { store: { id: s.id, name: s.name, slug: s.slug, currency: s.currency } });
  void qc.prefetchInfiniteQuery(listOptions(s.slug, DEFAULT_LIST));
  void qc.prefetchQuery({ queryKey: catalogKeys.categories(s.slug), queryFn: ({ signal }) => getCategories(s.slug, signal), staleTime: STALE });
}

/** Hover/focus on a product card. */
export function prefetchProduct(qc: QueryClient, slug: string, id: number) {
  void qc.prefetchQuery({ queryKey: catalogKeys.product(slug, id), queryFn: ({ signal }) => getProduct(slug, id, signal), staleTime: STALE });
}
