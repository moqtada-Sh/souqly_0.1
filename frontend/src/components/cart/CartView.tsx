// The cart, shared by the drawer and the /cart page: lines with a quantity stepper (optimistic), each line's
// `problem` as an inline note, the free-shipping progress, the subtotal, and checkout (disabled while canCheckout
// is false). Guests and other roles get a short explanation instead (a cart belongs to a shopper of one store).
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import type { CartLine, StoreSummary } from '@/api/types';
import { EmptyCartArt } from '@/components/brand/Illustrations';
import { ProductArt } from '@/components/brand/ProductArt';
import { EmptyState } from '@/components/shop/EmptyState';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { useCart, useCartMutations, useIsShopper, useMe } from '@/hooks/useCart';
import { useLocale, useSession } from '@/hooks/useStores';
import { cents, formatMoney, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { centsToFreeShipping, FREE_SHIPPING_FROM } from '@/lib/shipping';
import { safeNext } from '@/routes/next';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const MAX = 99;

export function LineProblemNote({ line }: { line: CartLine }) {
  const { t } = useTranslation();
  const lang = useLocale();
  if (!line.problem) return null;
  return (
    <p className="mt-1 text-sm font-medium text-tatreez" role="status">
      {t(`cart.problem.${line.problem}`, { n: formatNumber(line.stockQty ?? 0, lang), count: line.stockQty ?? 0 })}
    </p>
  );
}

function Line({ line, store, highlight, onClose }: { line: CartLine; store: StoreSummary; highlight: boolean; onClose?: () => void }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const { setQty } = useCartMutations();
  const max = Math.min(MAX, Math.max(line.qty, line.stockQty ?? MAX));
  const step = 'grid size-8 place-items-center rounded-[8px] hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent';
  const gone = line.problem === 'unavailable' || line.problem === 'inactive';
  return (
    <li className={cn('flex gap-3 py-4', highlight && '-mx-3 rounded-card bg-destructive/8 px-3 ring-1 ring-destructive/40')} data-product={line.productId}>
      <ProductArt id={line.productId} category="" title={line.title ?? ''} size="sm" className="size-16 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          {line.title ? (
            <Link to={`/s/${store.slug}/p/${line.productId}`} onClick={onClose} className="line-clamp-2 text-[15px] leading-snug font-medium hover:underline">
              <bdi>{line.title}</bdi>
            </Link>
          ) : (
            <span className="text-muted-foreground">{t('cart.unknownProduct')}</span>
          )}
          {line.lineTotal && <Money amount={line.lineTotal} currency={store.currency} className="shrink-0 font-display text-base font-semibold" />}
        </div>
        {line.price && !gone && (
          <p className="mt-0.5 text-sm text-muted-foreground">{t('cart.each', { price: formatMoney(line.price, store.currency, lang) })}</p>
        )}
        <LineProblemNote line={line} />
        <div className="mt-2 flex items-center gap-1">
          {!gone && (
            <div className="flex items-center rounded-control border bg-card" role="group" aria-label={t('product.quantity')}>
              <button type="button" className={step} disabled={line.qty <= 1} onClick={() => setQty.mutate({ productId: line.productId, qty: line.qty - 1 })} aria-label={t('product.less')}>
                <Minus className="size-3.5" />
              </button>
              <output className="num w-8 text-center text-sm font-semibold" aria-live="polite">{formatNumber(line.qty, lang)}</output>
              <button type="button" className={step} disabled={line.qty >= max} onClick={() => setQty.mutate({ productId: line.productId, qty: line.qty + 1 })} aria-label={t('product.more')}>
                <Plus className="size-3.5" />
              </button>
            </div>
          )}
          <button
            type="button"
            className="ms-auto inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => setQty.mutate({ productId: line.productId, qty: 0 })}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {t('cart.remove')}
          </button>
        </div>
      </div>
    </li>
  );
}

export function FreeShipping({ subtotal, currency }: { subtotal: string; currency: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const missing = centsToFreeShipping(subtotal);
  const pct = Math.min(100, Math.round((cents(subtotal) / cents(FREE_SHIPPING_FROM)) * 100));
  const away = `${Math.trunc(missing / 100)}.${String(missing % 100).padStart(2, '0')}`;
  return (
    <div>
      <p className="text-sm" aria-live="polite">
        {missing === 0 ? (
          <span className="font-medium text-success">{t('cart.freeUnlocked')}</span>
        ) : (
          t('cart.freeAway', { amount: formatMoney(away, currency, lang) })
        )}
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('cart.freeShipping')}>
        <div className={cn('h-full rounded-full transition-[width] duration-300 ease-out', missing === 0 ? 'bg-success' : 'bg-accent')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function NotShopper({ onClose }: { onClose?: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const loc = useLocation();
  return (
    <EmptyState
      art={<EmptyCartArt className="w-32" />}
      title={session ? t('cart.notShopperTitle') : t('cart.guestTitle')}
      body={session ? t('cart.notShopperBody') : t('cart.guestBody')}
      action={
        !session && (
          <Button asChild onClick={onClose}>
            <Link to={`/login?next=${encodeURIComponent(safeNext(loc.pathname + loc.search))}`}>{t('nav.login')}</Link>
          </Button>
        )
      }
    />
  );
}

export function CartView({ variant, highlight, onClose }: { variant: 'drawer' | 'page'; highlight?: number; onClose?: () => void }) {
  const { t } = useTranslation();
  const shopper = useIsShopper();
  const q = useCart();
  const meq = useMe();
  if (!shopper) return <NotShopper onClose={onClose} />;
  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  const store = meq.data?.store;
  if (q.isPending || !store)
    return (
      <div className="flex flex-col gap-4 p-5" aria-busy="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="size-16 rounded-[10px]" />
            <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/3" /><Skeleton className="h-8 w-28" /></div>
          </div>
        ))}
      </div>
    );
  const cart = q.data.cart;
  if (cart.lines.length === 0)
    return (
      <EmptyState
        art={<EmptyCartArt className="w-32" />}
        title={t('cart.emptyTitle')}
        body={t('cart.emptyBody', { store: store.name })}
        action={<Button asChild variant="outline" onClick={onClose}><Link to={`/s/${store.slug}`}>{t('cart.browse', { store: store.name })}</Link></Button>}
      />
    );
  const page = variant === 'page';
  return (
    <div className={cn(page ? 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]' : 'flex h-full flex-col')}>
      <ul className={cn('divide-y', page ? '' : 'flex-1 overflow-y-auto px-5')}>
        {cart.lines.map((l) => <Line key={l.productId} line={l} store={store} highlight={l.productId === highlight} onClose={onClose} />)}
      </ul>
      <div className={cn('flex flex-col gap-4', page ? 'self-start rounded-store border bg-card p-5' : 'border-t bg-card px-5 py-4')}>
        <FreeShipping subtotal={cart.subtotal} currency={store.currency} />
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground">{t('cart.subtotal')}</span>
          <Money amount={cart.subtotal} currency={store.currency} className="font-display text-2xl font-bold" amountClassName="price-mark" />
        </div>
        <p className="text-xs text-muted-foreground">{t('cart.checkedAtCheckout')}</p>
        {!cart.canCheckout && <p className="text-sm font-medium text-tatreez" role="status">{t('cart.fixLines')}</p>}
        <Button asChild={cart.canCheckout} size="lg" disabled={!cart.canCheckout} onClick={onClose}>
          {cart.canCheckout ? <Link to="/checkout">{t('cart.checkout')}</Link> : <span>{t('cart.checkout')}</span>}
        </Button>
        {!page && (
          <Button asChild variant="ghost" size="sm" onClick={onClose}>
            <Link to="/cart">{t('cart.viewPage')}</Link>
          </Button>
        )}
      </div>
    </div>
  );
}
