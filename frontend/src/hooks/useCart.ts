// The shopper's cart (role customer only). Quantity changes are optimistic: the line changes at once, the server's
// answer replaces it, and an error rolls it back with a toast. The store (currency) comes from /auth/me.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { authKeys, me } from '@/api/auth';
import { cartKeys, getCart, removeFromCart, setCartQty } from '@/api/cart';
import type { Cart } from '@/api/types';
import { errorMessage } from '@/lib/errors';
import { cents } from '@/lib/format';
import { useSession } from './useStores';

export function useIsShopper() {
  return useSession()?.user.role === 'customer';
}

export function useMe() {
  const session = useSession();
  return useQuery({ queryKey: authKeys.me, queryFn: ({ signal }) => me(signal), enabled: !!session, staleTime: 5 * 60_000 });
}

export function useCart() {
  const shopper = useIsShopper();
  return useQuery({ queryKey: cartKeys.cart, queryFn: ({ signal }) => getCart(signal), enabled: shopper, staleTime: 0 });
}

const money = (c: number) => `${Math.trunc(c / 100)}.${String(Math.abs(c % 100)).padStart(2, '0')}`;

/** The cart after setting one line locally (0 removes it): totals recomputed in integer cents, like the server. */
export function applyQty(cart: Cart, productId: number, qty: number): Cart {
  const lines = cart.lines
    .map((l) => {
      if (l.productId !== productId) return l;
      const problem = l.problem === 'insufficient_stock' && qty <= l.stockQty ? null : l.problem === null && qty > l.stockQty ? 'insufficient_stock' : l.problem;
      return { ...l, qty, lineTotal: money(cents(l.price) * qty), problem };
    })
    .filter((l) => l.qty > 0);
  const subtotal = lines.filter((l) => !l.problem).reduce((a, l) => a + cents(l.lineTotal), 0);
  return {
    lines,
    itemCount: lines.reduce((a, l) => a + l.qty, 0),
    subtotal: money(subtotal),
    canCheckout: lines.length > 0 && lines.every((l) => !l.problem),
  };
}

export function useCartMutations() {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const optimistic = {
    onMutate: async ({ productId, qty }: { productId: number; qty: number }) => {
      await qc.cancelQueries({ queryKey: cartKeys.cart });
      const prev = qc.getQueryData<{ cart: Cart }>(cartKeys.cart);
      if (prev) qc.setQueryData(cartKeys.cart, { cart: applyQty(prev.cart, productId, qty) });
      return { prev };
    },
    onError: (e: unknown, _v: unknown, ctx?: { prev?: { cart: Cart } }) => {
      if (ctx?.prev) qc.setQueryData(cartKeys.cart, ctx.prev);
      toast.error(errorMessage(e, t));
    },
    onSuccess: (r: { cart: Cart }) => qc.setQueryData(cartKeys.cart, r),
  };
  const setQty = useMutation({
    mutationFn: ({ productId, qty }: { productId: number; qty: number }) => (qty === 0 ? removeFromCart(productId) : setCartQty(productId, qty)),
    ...optimistic,
  });
  return { setQty };
}
