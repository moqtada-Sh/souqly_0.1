import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

// Defaults from the spec: catalogue 30 s fresh (cart/orders/health override with staleTime 0), retry once on
// network errors only, never on 4xx (and POST /checkout is a mutation: mutations never auto-retry).
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => count < 1 && err instanceof ApiError && err.status === 0 && err.code === 'NETWORK_ERROR',
    },
    mutations: { retry: false },
  },
});
