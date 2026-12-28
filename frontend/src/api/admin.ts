// Platform admin (role admin, no store): global reports on purpose. docs/api.md "Admin endpoints".
import { api } from '@/lib/api';
import type { AdminStoresPage, DailyReport, Health, ShardOverview, Tenants } from './types';

export const adminKeys = {
  report: (p: { until?: string; currency?: string }) => ['admin', 'report', p.until ?? '', p.currency ?? ''] as const,
  tenants: ['admin', 'tenants'] as const,
  stores: ['admin', 'stores'] as const,
  health: ['admin', 'health'] as const,
  shards: ['admin', 'shards'] as const,
};

export const dailyReport = (p: { until?: string; currency?: string }, signal?: AbortSignal) =>
  api<DailyReport>('/admin/reports/daily', { query: { until: p.until || null, currency: p.currency || null }, signal });
export const tenants = (signal?: AbortSignal) => api<Tenants>('/admin/tenants', { signal });
export const stores = (cursor: string | null, signal?: AbortSignal) => api<AdminStoresPage>('/admin/stores', { query: { cursor }, signal });
export const health = (signal?: AbortSignal) => api<Health>('/admin/health', { signal });
export const shards = (signal?: AbortSignal) => api<ShardOverview>('/admin/shards', { signal });
