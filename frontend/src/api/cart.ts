import { api } from '@/lib/api';
import type { Cart } from './types';

export const cartKeys = { cart: ['cart'] as const };
export const getCart = (signal?: AbortSignal) => api<{ cart: Cart }>('/cart', { signal });
export const addToCart = (productId: number, qty = 1) => api<{ cart: Cart }>('/cart/items', { method: 'POST', body: { productId, qty } });
