// Start a session from a login/register answer: keep the token, drop every cached answer of the previous user
// (cart, orders, profile), and pick where to go next.
import type { QueryClient } from '@tanstack/react-query';
import type { LoginResponse } from '@/api/types';
import { safeNext } from '@/routes/next';
import { authStore } from '@/stores/auth';

export function startSession(qc: QueryClient, r: LoginResponse) {
  qc.removeQueries({ queryKey: ['cart'] });
  qc.removeQueries({ queryKey: ['me'] });
  qc.removeQueries({ queryKey: ['auth'] });
  authStore.set({ token: r.token, expiresAt: r.expiresAt, user: r.user });
}

/** Shoppers go back to where they were; merchants and admins to their area unless `next` is inside it. */
export function destination(role: LoginResponse['user']['role'], next: string | null): string {
  const n = safeNext(next, '');
  if (role === 'merchant') return n.startsWith('/merchant') ? n : '/merchant';
  if (role === 'admin') return n.startsWith('/admin') ? n : '/admin';
  return n && !n.startsWith('/merchant') && !n.startsWith('/admin') ? n : '/';
}
