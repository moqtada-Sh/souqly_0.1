import { api } from '@/lib/api';
import type { GlobalSearch, ProductsPage, StoresPage } from './types';

export const catalogKeys = {
  stores: ['catalog', 'stores'] as const,
  storeProducts: (slug: string, page = 1) => ['catalog', 'store', slug, 'products', { page }] as const,
  search: (q: string) => ['catalog', 'search', q] as const,
};

export const listStores = (cursor: string | null, signal?: AbortSignal) =>
  api<StoresPage>('/stores', { query: { cursor }, signal });

export const storeProducts = (slug: string, page: number, signal?: AbortSignal) =>
  api<ProductsPage>(`/stores/${encodeURIComponent(slug)}/products`, { query: { page }, signal });

export const searchAll = (q: string, signal?: AbortSignal) => api<GlobalSearch>('/search', { query: { q }, signal });
