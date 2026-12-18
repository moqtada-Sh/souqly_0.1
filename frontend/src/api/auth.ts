import { api } from '@/lib/api';
import type { LoginResponse, MeResponse } from './types';

export const authKeys = { me: ['auth', 'me'] as const };

export const login = (body: { storeSlug: string; email: string; password: string }) =>
  api<LoginResponse>('/auth/login', { method: 'POST', body });
export const adminLogin = (body: { email: string; password: string }) =>
  api<LoginResponse>('/auth/admin/login', { method: 'POST', body });
export const register = (body: {
  storeSlug: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
  city?: string;
}) => api<LoginResponse>('/auth/register', { method: 'POST', body });
export const me = (signal?: AbortSignal) => api<MeResponse>('/auth/me', { signal });
