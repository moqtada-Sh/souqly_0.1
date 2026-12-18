// Product page: breadcrumb, large art, title, price, stock state (in stock / only N left / out of stock), quantity
// stepper and add to cart, the store it belongs to, and "more from this category" from the same store.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Loader2, Minus, PackageOpen, Plus, ShieldCheck, ShoppingBag, Tag, Truck } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { catalogKeys, categoryProducts, getProduct, getStore, prefetchStore, STALE } from '@/api/catalog';
import { sendProductView } from '@/api/events';
import type { ProductDetail, StoreSummary } from '@/api/types';
import { ProductArt } from '@/components/brand/ProductArt';
import { StoreMark } from '@/components/brand/StoreMark';
import { storeColor } from '@/components/brand/storeColor';
import { DirIcon } from '@/components/layout/DirIcon';
import { LOW_STOCK, ProductTile, ProductTileSkeleton, useAddToCart } from '@/components/shop/ProductTile';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatMoney, formatNumber } from '@/lib/format';
import { FREE_SHIPPING_FROM, SHIPPING_FEE } from '@/lib/shipping';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const MAX_QTY = 99;

function Crumbs({ store, product }: { store?: StoreSummary; product?: ProductDetail }) {
  const { t } = useTranslation();
  const sep = <DirIcon icon={ChevronRight} className="size-3.5 shrink-0 text-muted-foreground" />;
  const a = 'truncate rounded-[4px] text-muted-foreground hover:text-foreground';
  return (
    <nav aria-label={t('product.breadcrumb')} className="flex min-w-0 items-center gap-1.5 text-sm">
      <Link to="/" className={a}>{t('nav.stores')}</Link>
      {sep}
      {store ? <Link to={`/s/${store.slug}`} className={a} dir="auto">{store.name}</Link> : <Skeleton className="h-4 w-28" />}
      {product && (
        <>
          {sep}
          <Link to={`/s/${product.slug}?category=${encodeURIComponent(product.category)}`} className={a}>
            {t(`categories.${product.category}`, { defaultValue: product.category })}
          </Link>
        </>
      )}
    </nav>
  );
}

function Stock({ left }: { left: number }) {
  const { t } = useTranslation();
  const lang = useLocale();
  if (left <= 0) return <p className="font-medium text-tatreez">{t('product.soldOut')}</p>;
  if (left < LOW_STOCK) return <p className="font-medium text-tatreez">{t('product.onlyLeft', { count: left, n: formatNumber(left, lang) })}</p>;
  return (
    <p className="flex items-center gap-2 font-medium text-success">
      <span className="size-2 rounded-full bg-success" aria-hidden="true" />
      {t('product.inStock')}
    </p>
  );
}

function Buy({ product, store }: { product: ProductDetail; store: StoreSummary }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const max = Math.max(1, Math.min(MAX_QTY, product.stock_qty));
  const [qty, setQty] = useState(1);
  const { run, pending, soldOut } = useAddToCart(product, store);
  const step = 'grid size-11 place-items-center text-foreground hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent';
  return (
    <div className="mt-8 flex flex-wrap items-center gap-3">
      <div className="flex h-12 items-center overflow-hidden rounded-control border bg-card" role="group" aria-label={t('product.quantity')}>
        <button type="button" className={step} onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={soldOut || qty <= 1} aria-label={t('product.less')}>
          <Minus className="size-4" />
        </button>
        <output className="num w-10 text-center font-display text-lg font-semibold" aria-live="polite">{formatNumber(qty, lang)}</output>
        <button type="button" className={step} onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={soldOut || qty >= max} aria-label={t('product.more')}>
          <Plus className="size-4" />
        </button>
      </div>
      <Button size="lg" className="h-12 min-w-52 flex-1 sm:flex-none" disabled={soldOut || pending} onClick={() => run(qty)}>
        {pending ? <Loader2 className="animate-spin" /> : <ShoppingBag />}
        {soldOut ? t('product.soldOut') : t('product.addToCart')}
      </Button>
    </div>
  );
}

function StoreLine({ store }: { store: StoreSummary }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  return (
    <Link
      to={`/s/${store.slug}`}
      onPointerEnter={() => prefetchStore(qc, store)}
      className="mt-10 flex items-center gap-3 rounded-store border bg-card p-4 transition-colors hover:border-(--store)"
      style={{ '--store': storeColor(store.slug) } as CSSProperties}
    >
      <StoreMark name={store.name} slug={store.slug} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted-foreground">{t('product.soldBy')}</span>
        <span className="block truncate font-semibold" dir="auto">{store.name}</span>
      </span>
      <span className="text-sm font-medium text-primary">{t('product.visitStore')}</span>
    </Link>
  );
}

/** Real facts under the store card: shipping rule, stock, category and SKU, and the checkout guarantee. */
function Facts({ product, store }: { product: ProductDetail; store: StoreSummary }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const cat = t(`categories.${product.category}`, { defaultValue: product.category });
  const left = product.stock_qty;
  const row = 'flex items-start gap-3 py-3.5';
  const icon = 'mt-0.5 size-[18px] shrink-0 text-muted-foreground';
  return (
    <ul className="mt-6 divide-y border-y text-[15px]">
      <li className={row}>
        <Truck className={icon} aria-hidden="true" />
        <span>
          {/* ISO code before the amount, as everywhere: "ILS 50.00" */}
          {t('product.shipping', { from: formatMoney(FREE_SHIPPING_FROM, store.currency, lang), fee: formatMoney(SHIPPING_FEE, store.currency, lang) })}
        </span>
      </li>
      {left > 0 && left < LOW_STOCK && (
        <li className={row}>
          <PackageOpen className={icon} aria-hidden="true" />
          <span className="font-medium text-tatreez">{t('product.onlyLeft', { count: left, n: formatNumber(left, lang) })}</span>
        </li>
      )}
      <li className={row}>
        <Tag className={icon} aria-hidden="true" />
        <span className="flex flex-wrap gap-x-6 gap-y-1">
          <span>
            <span className="text-muted-foreground">{t('product.category')} </span>
            <Link to={`/s/${store.slug}?category=${encodeURIComponent(product.category)}`} className="font-medium hover:underline">{cat}</Link>
          </span>
          <span>
            <span className="text-muted-foreground">{t('product.sku')} </span>
            <bdi className="num font-medium" dir="ltr">{product.sku}</bdi>
          </span>
        </span>
      </li>
      <li className={row}>
        <ShieldCheck className={icon} aria-hidden="true" />
        <span className="text-muted-foreground">{t('product.allOrNothing')}</span>
      </li>
    </ul>
  );
}

function Rail({ product, store }: { product: ProductDetail; store: StoreSummary }) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: catalogKeys.rail(store.slug, product.category),
    queryFn: ({ signal }) => categoryProducts(store.slug, product.category, signal),
    staleTime: STALE,
  });
  const items = (q.data?.products ?? []).filter((p) => p.id !== product.id && p.stock_qty > 0).slice(0, 10);
  if (q.isSuccess && items.length === 0) return null;
  const cat = t(`categories.${product.category}`, { defaultValue: product.category });
  return (
    <section className="mt-24" aria-labelledby="rail-title">
      <div className="flex items-end justify-between gap-4">
        <h2 id="rail-title" className="text-h2">{t('product.moreFrom', { category: cat })}</h2>
        <Link to={`/s/${store.slug}?category=${encodeURIComponent(product.category)}`} className="shrink-0 text-sm font-medium text-primary hover:underline">
          {t('product.seeAll')}
        </Link>
      </div>
      <div className="-mx-4 mt-8 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-6 sm:overflow-visible sm:px-0 lg:grid-cols-4 xl:grid-cols-5 lg:[&>*:nth-child(n+9)]:hidden xl:[&>*:nth-child(n+9)]:block">
        {q.isPending
          ? Array.from({ length: 4 }, (_, i) => <div key={i} className="w-[46%] shrink-0 sm:w-auto"><ProductTileSkeleton /></div>)
          : items.map((p) => (
              <div key={p.id} className="w-[46%] shrink-0 snap-start sm:w-auto">
                <ProductTile product={p} store={store} showStore={false} />
              </div>
            ))}
      </div>
    </section>
  );
}

export function Component() {
  const { t } = useTranslation();
  const { slug = '', id: rawId = '' } = useParams();
  const id = Number(rawId);
  const valid = Number.isInteger(id) && id > 0;
  const pq = useQuery({ queryKey: catalogKeys.product(slug, id), queryFn: ({ signal }) => getProduct(slug, id, signal), staleTime: STALE, enabled: valid });
  const sq = useQuery({ queryKey: catalogKeys.store(slug), queryFn: ({ signal }) => getStore(slug, signal), staleTime: STALE });
  const product = pq.data?.product;
  const store = sq.data?.store;
  useTitle(product?.title);
  // product_view: shoppers of this store only, once per product per session (the rules live in sendProductView)
  const viewed = product?.id;
  const storeId = store?.id;
  useEffect(() => {
    if (viewed && storeId) sendProductView(viewed, storeId);
  }, [viewed, storeId]);

  if (!valid) return <ErrorView kind="404" />;
  if (pq.isError) return <ErrorView kind={kindOf(pq.error)} onRetry={() => void pq.refetch()} />;
  if (sq.isError) return <ErrorView kind={kindOf(sq.error)} onRetry={() => void sq.refetch()} />;

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8">
      <Crumbs store={store} product={product} />
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-2 md:gap-12 lg:gap-16">
        {product ? (
          <ProductArt id={product.id} category={product.category} title={product.title} size="lg" className="aspect-square w-full rounded-store" />
        ) : (
          <Skeleton className="aspect-square w-full rounded-store" />
        )}
        <div className="flex min-w-0 flex-col md:pt-4">
          {product && store ? (
            <>
              <p className="text-sm font-medium text-muted-foreground">{t(`categories.${product.category}`, { defaultValue: product.category })}</p>
              <h1 className="mt-2 font-display text-[2.5rem] leading-[1.05] font-bold tracking-heading text-balance"><bdi>{product.title}</bdi></h1>
              <Money amount={product.price} currency={store.currency} className="mt-7 self-start text-[2.75rem] leading-none" amountClassName="price-mark" />
              <div className="mt-5"><Stock left={product.stock_qty} /></div>
              <Buy product={product} store={store} />
              <StoreLine store={store} />
              <Facts product={product} store={store} />
            </>
          ) : (
            <>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-3 h-10 w-4/5" />
              <Skeleton className="mt-3 h-3 w-28" />
              <Skeleton className="mt-8 h-11 w-40" />
              <Skeleton className="mt-6 h-5 w-28" />
              <Skeleton className="mt-8 h-12 w-72" />
              <Skeleton className="mt-10 h-[74px] w-full rounded-store" />
            </>
          )}
        </div>
      </div>
      {product && store && <Rail product={product} store={store} />}
    </div>
  );
}
