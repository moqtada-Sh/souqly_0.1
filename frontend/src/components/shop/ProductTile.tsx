// Product card: art (4:5), title, store, price (condensed, saffron mark) and a "+" that appears on hover/focus.
// Adding works for a shopper of this store; anyone else is sent to sign in to that store and come back here.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { addToCart, cartKeys } from '@/api/cart';
import type { ProductCard, StoreSummary } from '@/api/types';
import { ProductArt } from '@/components/brand/ProductArt';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocale, useSession } from '@/hooks/useStores';
import { errorMessage } from '@/lib/errors';
import { formatMoney, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

export const LOW_STOCK = 10; // same line as the merchant's "low stock" filter (stock < 10)

function AddButton({ product, store }: { product: ProductCard; store: StoreSummary }) {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const here = `/s/${store.slug}/p/${product.id}`;
  const mine = session?.user.role === 'customer' && session.user.storeId === store.id;
  const add = useMutation({
    mutationFn: () => addToCart(product.id, 1),
    onSuccess: (r) => {
      qc.setQueryData(cartKeys.cart, r);
      toast.success(t('product.added'), { description: product.title });
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const soldOut = product.stock_qty <= 0;
  return (
    <button
      type="button"
      disabled={soldOut || add.isPending}
      aria-label={t('product.addNamed', { title: product.title })}
      onClick={() => {
        if (mine) add.mutate();
        else if (session) toast.info(t('product.otherStore', { store: store.name }));
        else navigate(`/login?store=${encodeURIComponent(store.slug)}&next=${encodeURIComponent(here)}`);
      }}
      className={cn(
        'absolute end-3 bottom-3 grid size-10 place-items-center rounded-control bg-card text-foreground transition-[opacity,background-color,color] duration-150',
        'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
        'hover:bg-primary hover:text-primary-foreground disabled:hidden',
        add.isPending && 'opacity-100',
      )}
    >
      {add.isPending ? <Loader2 className="size-5 animate-spin" /> : <Plus className="size-5" strokeWidth={2.2} />}
    </button>
  );
}

export function ProductTile({ product, store, showStore = true }: { product: ProductCard; store: StoreSummary; showStore?: boolean }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const left = product.stock_qty;
  return (
    <article className="group relative flex flex-col">
      <div className="relative">
        <Link to={`/s/${store.slug}/p/${product.id}`} className="block rounded-card" tabIndex={-1} aria-hidden="true">
          <ProductArt id={product.id} category={product.category} title={product.title} className="aspect-[4/5] w-full" />
        </Link>
        <AddButton product={product} store={store} />
      </div>
      <div className="mt-3 flex flex-col gap-0.5">
        <h3 className="line-clamp-2 text-[15px] leading-snug font-medium">
          <Link to={`/s/${store.slug}/p/${product.id}`} className="rounded-[4px] hover:underline hover:underline-offset-4" dir="auto">
            {product.title}
          </Link>
        </h3>
        {showStore && <p className="truncate text-sm text-muted-foreground" dir="auto">{store.name}</p>}
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="price-mark num text-xl">{formatMoney(product.price, store.currency, lang)}</span>
          {left <= 0 ? (
            <span className="text-sm font-medium text-tatreez">{t('product.soldOut')}</span>
          ) : left < LOW_STOCK ? (
            <span className="text-sm font-medium text-tatreez">{t('product.onlyLeft', { count: left, n: formatNumber(left, lang) })}</span>
          ) : null}
        </p>
      </div>
    </article>
  );
}

export function ProductTileSkeleton() {
  return (
    <div className="flex flex-col" aria-hidden="true">
      <Skeleton className="aspect-[4/5] w-full rounded-card" />
      <Skeleton className="mt-3 h-4 w-5/6" />
      <Skeleton className="mt-2 h-3 w-1/2" />
      <Skeleton className="mt-2.5 h-5 w-20" />
    </div>
  );
}
