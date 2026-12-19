// Store page: shop-front header (awning, mark, name, product count, currency), the store's own search, category
// chips with counts, sort (newest / lowest price), the product grid with "load more" (pages 1–3 by number on the
// default list, then the cursor), the next page prefetched near the end. All state lives in the URL.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import { catalogKeys, getCategories, getStore, listOptions, searchStore, STALE, type ListParams } from '@/api/catalog';
import type { ProductSort, StoreSummary } from '@/api/types';
import { Awning } from '@/components/brand/Awning';
import { StoreMark } from '@/components/brand/StoreMark';
import { storeColor } from '@/components/brand/storeColor';
import { EmptyState } from '@/components/shop/EmptyState';
import { PRODUCT_GRID, ProductTile, ProductTileSkeleton } from '@/components/shop/ProductTile';
import { SearchField } from '@/components/shop/SearchField';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePagedReveal } from '@/hooks/usePagedReveal';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const GRID = PRODUCT_GRID;

function Header({ store, total }: { store?: StoreSummary; total?: number }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const color = store ? storeColor(store.slug) : undefined;
  return (
    <header className="border-b bg-card" style={color ? ({ '--store': color } as CSSProperties) : undefined}>
      {color ? <Awning color={color} className="h-3" /> : <div className="h-3 bg-muted" />}
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-7 sm:gap-5 sm:px-6 sm:py-9">
        {store ? <StoreMark name={store.name} slug={store.slug} size="lg" /> : <Skeleton className="size-16 rounded-[16px]" />}
        <div className="min-w-0">
          {store ? (
            <h1 className="text-h2"><bdi dir="auto" className="bidi-trunc">{store.name}</bdi></h1>
          ) : (
            <Skeleton className="h-9 w-64" />
          )}
          <p className="mt-1 text-muted-foreground">
            {total === undefined ? <Skeleton className="inline-block h-4 w-40 align-middle" /> : t('home.storeMeta', { count: total, n: formatNumber(total, lang) })}
            {store && (
              <>
                {' · '}
                <span className="num" dir="ltr">{store.currency}</span>
              </>
            )}
          </p>
        </div>
      </div>
    </header>
  );
}

function Chips({ slug, active, onPick }: { slug: string; active: string | null; onPick: (c: string | null) => void }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const cats = useQuery({ queryKey: catalogKeys.categories(slug), queryFn: ({ signal }) => getCategories(slug, signal), staleTime: STALE });
  const total = cats.data?.categories.reduce((a, c) => a + c.products, 0);
  const chip = (on: boolean) =>
    cn(
      'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control border px-3.5 text-sm font-medium transition-colors',
      on ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/40',
    );
  if (cats.isPending) return <div className="flex gap-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9 w-24" />)}</div>;
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label={t('store.categories')}>
      <button type="button" className={chip(active === null)} aria-pressed={active === null} onClick={() => onPick(null)}>
        {t('store.all')}
        {total !== undefined && <span className="num text-xs opacity-70">{formatNumber(total, lang)}</span>}
      </button>
      {cats.data?.categories.map((c) => (
        <button key={c.category} type="button" className={chip(active === c.category)} aria-pressed={active === c.category} onClick={() => onPick(c.category)}>
          {t(`categories.${c.category}`, { defaultValue: c.category })}
          <span className="num text-xs opacity-70">{formatNumber(c.products, lang)}</span>
        </button>
      ))}
    </div>
  );
}

function Sort({ value, onChange }: { value: ProductSort; onChange: (s: ProductSort) => void }) {
  const { t } = useTranslation();
  const opt = (s: ProductSort, label: string) => (
    <button
      type="button"
      aria-pressed={value === s}
      onClick={() => onChange(s)}
      className={cn('h-8 rounded-[8px] px-3 text-sm font-medium transition-colors', value === s ? 'bg-card text-foreground ring-1 ring-border' : 'text-muted-foreground hover:text-foreground')}
    >
      {label}
    </button>
  );
  return (
    <div className="inline-flex shrink-0 items-center gap-1 rounded-control bg-muted p-1" role="group" aria-label={t('store.sort')}>
      {opt('newest', t('store.newest'))}
      {opt('price_asc', t('store.cheapest'))}
    </div>
  );
}

function Products({ store, params }: { store: StoreSummary; params: ListParams }) {
  const { t } = useTranslation();
  const q = useInfiniteQuery(listOptions(store.slug, params));
  const reveal = usePagedReveal(q);
  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  const items = reveal.pages.flatMap((p) => p.products);
  if (q.isSuccess && items.length === 0) return <EmptyState title={t('store.emptyTitle')} body={t('store.emptyBody')} />;
  return (
    <>
      {/* the tiles are h3: keep the outline h1 → h2 → h3 */}
      <h2 className="sr-only">{t('store.productsHeading')}</h2>
      <div className={GRID}>
        {items.map((p) => <ProductTile key={p.id} product={p} store={store} showStore={false} />)}
        {(q.isPending || reveal.loadingMore) && Array.from({ length: 8 }, (_, i) => <ProductTileSkeleton key={`sk${i}`} />)}
      </div>
      <div ref={reveal.sentinel} aria-hidden="true" />
      {reveal.canMore && !q.isPending && (
        <div className="mt-12 flex justify-center">
          <Button variant="outline" size="lg" disabled={reveal.loadingMore} onClick={reveal.more}>
            {t('store.more')}
          </Button>
        </div>
      )}
    </>
  );
}

function Results({ store, term, onClear }: { store: StoreSummary; term: string; onClear: () => void }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const q = useQuery({ queryKey: catalogKeys.storeSearch(store.slug, term), queryFn: ({ signal }) => searchStore(store.slug, term, signal), staleTime: STALE });
  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  const items = q.data?.products ?? [];
  return (
    <>
      <h2 className="sr-only">{t('store.productsHeading')}</h2>
      <p className="mb-6 text-muted-foreground" aria-live="polite">
        {q.isPending ? t('palette.searching') : t('store.results', { count: items.length, n: formatNumber(items.length, lang), q: term })}
      </p>
      {q.isSuccess && items.length === 0 ? (
        <EmptyState title={t('palette.noResults', { q: term })} body={t('store.noResultsBody')} action={<Button variant="outline" onClick={onClear}>{t('store.showAll')}</Button>} />
      ) : (
        <div className={GRID}>
          {q.isPending ? Array.from({ length: 8 }, (_, i) => <ProductTileSkeleton key={i} />) : items.map((p) => <ProductTile key={p.id} product={p} store={store} showStore={false} />)}
        </div>
      )}
    </>
  );
}

export function Component() {
  const { slug = '' } = useParams();
  const { t } = useTranslation();
  const [sp, setSp] = useSearchParams();
  const store = useQuery({ queryKey: catalogKeys.store(slug), queryFn: ({ signal }) => getStore(slug, signal), staleTime: STALE });
  const cats = useQuery({ queryKey: catalogKeys.categories(slug), queryFn: ({ signal }) => getCategories(slug, signal), staleTime: STALE });
  const s = store.data?.store;
  useTitle(s?.name);

  const category = sp.get('category') || null;
  const sort: ProductSort = sp.get('sort') === 'price_asc' ? 'price_asc' : 'newest';
  const term = (sp.get('q') ?? '').trim();
  const searching = term.length >= 2;
  const set = (k: string, v: string | null) =>
    setSp((prev) => {
      const n = new URLSearchParams(prev);
      if (v) n.set(k, v);
      else n.delete(k);
      if (k !== 'q') n.delete('q');
      return n;
    });

  if (store.isError) return <ErrorView kind={kindOf(store.error)} onRetry={() => void store.refetch()} />;
  const total = cats.data?.categories.reduce((a, c) => a + c.products, 0);

  return (
    <>
      <Header store={s} total={total} />
      <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6">
        <SearchField
          value={term}
          onSubmit={(v) => set('q', v.length >= 2 ? v : null)}
          label={t('store.searchLabel', { store: s?.name ?? '' })}
          placeholder={t('store.searchPlaceholder')}
          className="max-w-xl"
        />
        {!searching && (
          <div className="mt-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <Chips slug={slug} active={category} onPick={(c) => set('category', c)} />
            <Sort value={sort} onChange={(v) => set('sort', v === 'newest' ? null : v)} />
          </div>
        )}
        <div className="mt-8">
          {!s ? (
            <div className={GRID}>{Array.from({ length: 8 }, (_, i) => <ProductTileSkeleton key={i} />)}</div>
          ) : searching ? (
            <Results store={s} term={term} onClear={() => set('q', null)} />
          ) : (
            <Products key={`${sort}|${category ?? ''}`} store={s} params={{ sort, category }} />
          )}
        </div>
      </div>
    </>
  );
}
