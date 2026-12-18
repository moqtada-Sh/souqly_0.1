// product_view: sent by a signed-in shopper of the product's store, once per product per browser session,
// fire-and-forget (a failure is never shown). Guests and other roles send nothing.
import { api } from '@/lib/api';
import { authStore } from '@/stores/auth';

const KEY = 'souqly.viewed';

function seen(): Set<number> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as number[]);
  } catch {
    return new Set();
  }
}

export function sendProductView(productId: number, storeId: number): boolean {
  const s = authStore.get();
  if (!s || s.user.role !== 'customer' || s.user.storeId !== storeId) return false;
  const done = seen();
  if (done.has(productId)) return false;
  done.add(productId);
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...done].slice(-500)));
  } catch {
    /* private mode: at worst one more view per reload */
  }
  void api<null>('/events/product-view', { method: 'POST', body: { productId } }).catch(() => undefined);
  return true;
}
