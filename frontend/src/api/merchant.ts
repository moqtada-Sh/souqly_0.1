// Merchant area (role merchant): the token's own store only; another store's product or order answers 404.
import { api } from '@/lib/api';
import type {
  Dashboard, Funnel, MerchantCustomersPage, MerchantOrderDetail, MerchantOrdersPage, MerchantProduct,
  MerchantProductsPage, OrderStatus,
} from './types';

export const merchantKeys = {
  all: ['merchant'] as const,
  dashboard: ['merchant', 'dashboard'] as const,
  funnel: ['merchant', 'funnel'] as const,
  products: (q: { q?: string; low?: boolean }) => ['merchant', 'products', q] as const,
  productsAll: ['merchant', 'products'] as const,
  orders: (status: OrderStatus | null) => ['merchant', 'orders', status ?? 'all'] as const,
  ordersAll: ['merchant', 'orders'] as const,
  order: (id: number) => ['merchant', 'order', id] as const,
  customers: ['merchant', 'customers'] as const,
};

export const dashboard = (signal?: AbortSignal) => api<Dashboard>('/merchant/dashboard', { signal });
/** events scan: its own request, after the dashboard (docs/api.md) */
export const funnel = (signal?: AbortSignal) => api<Funnel>('/merchant/dashboard/funnel', { signal, timeoutMs: 130_000 });

export const products = (p: { cursor?: string | null; q?: string; low?: boolean }, signal?: AbortSignal) =>
  api<MerchantProductsPage>('/merchant/products', {
    query: { cursor: p.cursor ?? null, q: p.q || null, low: p.low ? 1 : null },
    signal,
  });
export interface NewProduct {
  sku: string;
  title: string;
  category: string;
  price: string;
  stock_qty: number;
  is_active: boolean;
}
export const createProduct = (body: NewProduct) =>
  api<{ product: MerchantProduct }>('/merchant/products', { method: 'POST', body });
export const updateProduct = (id: number, body: Partial<Pick<MerchantProduct, 'title' | 'category' | 'price'>> & { is_active?: boolean }) =>
  api<{ product: MerchantProduct }>(`/merchant/products/${id}`, { method: 'PATCH', body });
export const adjustStock = (id: number, delta: number) =>
  api<{ product: MerchantProduct }>(`/merchant/products/${id}/stock`, { method: 'PATCH', body: { delta } });

export const orders = (p: { status: OrderStatus | null; cursor?: string | null }, signal?: AbortSignal) =>
  api<MerchantOrdersPage>('/merchant/orders', { query: { status: p.status, cursor: p.cursor ?? null }, signal });
export const order = (id: number, signal?: AbortSignal) => api<MerchantOrderDetail>(`/merchant/orders/${id}`, { signal });
export interface StatusChange {
  change: { from: OrderStatus; to: OrderStatus; restocked: number };
  order: MerchantOrderDetail['order'];
  allowed: OrderStatus[];
}
export const setOrderStatus = (id: number, status: OrderStatus) =>
  api<StatusChange>(`/merchant/orders/${id}/status`, { method: 'PATCH', body: { status } });

export const customers = (cursor: string | null, signal?: AbortSignal) =>
  api<MerchantCustomersPage>('/merchant/customers', { query: { cursor }, signal });
