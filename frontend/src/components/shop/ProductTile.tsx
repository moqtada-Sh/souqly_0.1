// Product card: art (4:5), title, store, price (condensed, saffron mark) and a "+" that appears on hover/focus.
// Adding works for a shopper of this store; anyone else is sent to sign in to that store and come back here.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { addToCart, cartKeys } from '@/api/cart';
import { prefetchProduct } from '@/api/catalog';
import { cartDrawer } from '@/components/cart/cart-store';
import type { ProductCard, StoreSummary } from '@/api/types';
import { ProductArt } from '@/components/brand/ProductArt';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocale, useSession } from '@/hooks/useStores';
import { errorMessage } from '@/lib/errors';
import { Money } from '@/components/ui/money';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Product grids (store, search, rails): 2 → 3 → 4 → 5 columns (≥ 1280px). */
export const PRODUCT_GRID = 'grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4 xl:grid-cols-5';

export const LOW_STOCK = 10; // same line as the merchant's "low stock" filter (stock < 10)

/** What a tile needs. Search hits have no category or stock: the art falls back to a hashed hue, no stock line. */
export type TileProduct = Pick<ProductCard, 'id' | 'title' | 'price'> & Partial<Pick<ProductCard, 'category' | 'stock_qty'>>;

/** Add to cart for a shopper of this store; a guest goes to sign in to that store and comes back; a signed-in user
 *  of another store (or a merchant/admin) is told why. */
export function useAddToCart(product: TileProduct, store: StoreSummary) {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const here = `/s/${store.slug}/p/${product.id}`;
  const mine = session?.user.role === 'customer' && session.user.storeId === store.id;
  const add = useMutation({
    mutationFn: (qty: number) => addToCart(product.id, qty),
    onSuccess: (r) => {
      qc.setQueryData(cartKeys.cart, r);
      toast.success(t('product.added'), { description: product.title, action: { label: t('cart.view'), onClick: () => cartDrawer.set(true) } });
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const run = (qty = 1) => {
    if (mine) add.mutate(qty);
    else if (session) toast.info(t('product.otherStore', { store: store.name }));
    else navigate(`/login?store=${encodeURIComponent(store.slug)}&next=${encodeURIComponent(here)}`);
  };
  return { run, pending: add.isPending, soldOut: product.stock_qty !== undefined && product.stock_qty <= 0 };
}

function AddButton({ product, store }: { product: TileProduct; store: StoreSummary }) {
  const { t } = useTranslation();
  const { run, pending, soldOut } = useAddToCart(product, store);
  return (
    <button
      type="button"
      disabled={soldOut || pending}
      aria-label={t('product.addNamed', { title: product.title })}
      onClick={() => run(1)}
      className={cn(
        'absolute end-3 bottom-3 grid size-10 place-items-center rounded-control bg-card text-foreground transition-[opacity,background-color,color] duration-150',
        'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
        'hover:bg-primary hover:text-primary-foreground disabled:hidden',
        pending && 'opacity-100',
      )}
    >
      {pending ? <Loader2 className="size-5 animate-spin" /> : <Plus className="size-5" strokeWidth={2.2} />}
    </button>
  );
}

/** `ratio`: square everywhere; portrait (4:5) only for the home page's "New in the souq". */
export function ProductTile({ product, store, showStore = true, ratio = 'square' }: { product: TileProduct; store: StoreSummary; showStore?: boolean; ratio?: 'square' | 'portrait' }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const left = product.stock_qty;
  const qc = useQueryClient();
  const intent = () => prefetchProduct(qc, store.slug, product.id);
  return (
    <article className="group relative flex flex-col" onPointerEnter={intent} onFocus={intent}>
      <div className="relative">
        <Link to={`/s/${store.slug}/p/${product.id}`} className="block rounded-card" tabIndex={-1} aria-hidden="true">
          <ProductArt id={product.id} category={product.category ?? ''} title={product.title} className={cn(ratio === 'portrait' ? 'aspect-[4/5]' : 'aspect-square', 'w-full')} />
        </Link>
        <AddButton product={product} store={store} />
      </div>
      <div className="mt-3 flex flex-col gap-0.5">
        <h3 className="line-clamp-2 text-[15px] leading-snug font-medium">
          <Link to={`/s/${store.slug}/p/${product.id}`} className="rounded-[4px] hover:underline hover:underline-offset-4" dir="auto">
            {product.title}
          </Link>
        </h3>
        {showStore && <p className="text-sm text-muted-foreground"><bdi dir="auto" className="bidi-trunc">{store.name}</bdi></p>}
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Money amount={product.price} currency={store.currency} className="text-xl" amountClassName="price-mark" />
          {left === undefined ? null : left <= 0 ? (
            <span className="text-sm font-medium text-tatreez">{t('product.soldOut')}</span>
          ) : left < LOW_STOCK ? (
            <span className="text-sm font-medium text-tatreez">{t('product.onlyLeft', { count: left, n: formatNumber(left, lang) })}</span>
          ) : null}
        </p>
      </div>
    </article>
  );
}

export function ProductTileSkeleton({ ratio = 'square' }: { ratio?: 'square' | 'portrait' }) {
  return (
    <div className="flex flex-col" aria-hidden="true">
      <Skeleton className={cn(ratio === 'portrait' ? 'aspect-[4/5]' : 'aspect-square', 'w-full rounded-card')} />
      <Skeleton className="mt-3 h-4 w-5/6" />
      <Skeleton className="mt-2 h-3 w-1/2" />
      <Skeleton className="mt-2.5 h-5 w-20" />
    </div>
  );
}
