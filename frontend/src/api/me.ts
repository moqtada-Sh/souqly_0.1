import { api } from '@/lib/api';
import type { MyOrderDetail, MyOrdersPage, RecentlyViewed } from './types';

export const meKeys = {
  orders: ['me', 'orders'] as const,
  order: (n: string) => ['me', 'order', n] as const,
  recent: ['me', 'recently-viewed'] as const,
};
export const myOrders = (cursor: string | null, signal?: AbortSignal) => api<MyOrdersPage>('/me/orders', { query: { cursor }, signal });
export const myOrder = (n: string, signal?: AbortSignal) => api<MyOrderDetail>(`/me/orders/${encodeURIComponent(n)}`, { signal });
export const recentlyViewed = (signal?: AbortSignal) => api<RecentlyViewed>('/me/recently-viewed', { signal });
