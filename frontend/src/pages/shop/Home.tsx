// Home: hero (headline, lede, search that opens the palette), the souq arcade (first 12 stores, real data), one
// line of facts, new products from two stores, every store as a shop front (cursor pages), and how it works.
import { useInfiniteQuery, useQueries, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { catalogKeys, listStores, prefetchStore, STALE, storeProducts } from '@/api/catalog';
import type { ProductCard, StoreCard } from '@/api/types';
import { palette } from '@/components/palette/palette-store';
import { HeroWindow } from '@/components/shop/HeroWindow';
import { ProductTile, ProductTileSkeleton } from '@/components/shop/ProductTile';
import { StoreDoor, StoreDoorSkeleton } from '@/components/shop/StoreDoor';
import { StoreFront, StoreFrontSkeleton } from '@/components/shop/StoreFront';
import { Button } from '@/components/ui/button';
import { useMedia } from '@/hooks/useMedia';
import { usePagedReveal } from '@/hooks/usePagedReveal';
import { useLocale } from '@/hooks/useStores';
import { formatNumber } from '@/lib/format';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const MOBILE_STORES = 8;

function Hero({ storeSlug }: { storeSlug?: string }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    palette.open(q.trim());
  };
  return (
    <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:pt-16" aria-labelledby="hero-title">
      <div className="min-w-0">
        <h1 id="hero-title" className="text-hero max-w-[14ch] text-balance">{t('home.title')}</h1>
        <p className="mt-6 max-w-[46ch] text-lede text-muted-foreground">{t('home.lede')}</p>
        <form role="search" onSubmit={submit} className="mt-8 flex h-[60px] max-w-2xl items-center gap-2 rounded-control border border-input bg-card ps-4 pe-1.5 focus-within:border-primary focus-within:ring-4 focus-within:ring-ring/25">
          <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <label htmlFor="hero-q" className="sr-only">{t('home.searchLabel')}</label>
          <input
            id="hero-q"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('home.searchPlaceholder')}
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
          <Button type="submit" className="h-12 shrink-0 px-4 sm:px-5">
            <span className="sm:hidden">{t('nav.search')}</span>
            <span className="hidden sm:inline">{t('home.searchButton')}</span>
          </Button>
        </form>
      </div>
      <HeroWindow storeSlug={storeSlug} />
    </section>
  );
}

function Arcade({ stores, loading }: { stores: StoreCard[]; loading: boolean }) {
  const { t } = useTranslation();
  const row = 'flex gap-6 pe-6 sm:gap-8 sm:pe-8';
  return (
    <section className="arcade mt-14 pb-2 sm:mt-16" aria-label={t('home.arcadeLabel')}>
      <div className="arcade-track">
        {loading ? (
          <div className={row}>{Array.from({ length: 8 }, (_, i) => <StoreDoorSkeleton key={i} />)}</div>
        ) : (
          <>
            <ul className={row}>
              {stores.map((s) => <li key={s.id}><StoreDoor store={s} /></li>)}
            </ul>
            {/* the loop's second half: hidden from assistive tech and the tab order */}
            <ul className={`${row} arcade-copy`} aria-hidden="true" {...{ inert: '' }}>
              {stores.map((s) => <li key={s.id}><StoreDoor store={s} inert /></li>)}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function Facts() {
  const { t } = useTranslation();
  const lang = useLocale();
  const c = (n: number) => formatNumber(n, lang, { notation: 'compact', maximumFractionDigits: 2 });
  return (
    <p className="mx-auto mt-12 max-w-7xl border-y px-4 py-5 text-base text-muted-foreground sm:px-6">
      {t('home.facts', { stores: formatNumber(200, lang), products: formatNumber(60_000, lang), shoppers: c(1_490_000), orders: c(5_700_000) })}
    </p>
  );
}

function NewProducts({ stores }: { stores: StoreCard[] }) {
  const { t } = useTranslation();
  // the two stores with the most active products on the first page: a stable, real pick
  const picks = useMemo(() => [...stores].sort((a, b) => b.products - a.products || a.id - b.id).slice(0, 2), [stores]);
  const qs = useQueries({
    queries: picks.map((s) => ({
      queryKey: catalogKeys.storeProducts(s.slug, 1),
      queryFn: ({ signal }: { signal: AbortSignal }) => storeProducts(s.slug, 1, signal),
      staleTime: STALE,
    })),
  });
  const loading = picks.length === 0 || qs.some((q) => q.isPending);
  // in-stock only (no "sold out" on the front page), then interleave 4 + 4 so both stores show in the first row
  const avail = picks.map((_, k) => (qs[k]?.data?.products ?? []).filter((p) => p.stock_qty > 0));
  const items: { p: ProductCard; s: StoreCard }[] = [];
  for (let i = 0; i < 4; i++) {
    picks.forEach((s, k) => {
      const p = avail[k]?.[i];
      if (p) items.push({ p, s });
    });
  }
  return (
    <section className="mx-auto mt-20 max-w-7xl px-4 sm:px-6" aria-labelledby="new-title" id="new">
      <h2 id="new-title" className="text-h2">{t('home.newTitle')}</h2>
      <p className="mt-2 text-muted-foreground">
        {picks.length === 2 ? t('home.newBody', { a: picks[0]!.name, b: picks[1]!.name }) : ' '}
      </p>
      <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4">
        {loading ? Array.from({ length: 8 }, (_, i) => <ProductTileSkeleton key={i} ratio="portrait" />) : items.map(({ p, s }) => <ProductTile key={p.id} product={p} store={s} ratio="portrait" />)}
      </div>
    </section>
  );
}

function AllStores({ q }: { q: ReturnType<typeof useStoresPages> }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const reveal = usePagedReveal(q);
  const all = reveal.pages.flatMap((p) => p.stores);
  // phones start with 8 stores; "show more" first reveals the rest of the loaded page, then fetches the next one
  const narrow = useMedia('(max-width: 639px)');
  const [expanded, setExpanded] = useState(false);
  const clipped = narrow && !expanded && all.length > MOBILE_STORES;
  const stores = clipped ? all.slice(0, MOBILE_STORES) : all;
  return (
    <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6" aria-labelledby="stores-title" id="stores">
      <h2 id="stores-title" className="text-h2">{t('home.storesTitle')}</h2>
      <p className="mt-2 text-muted-foreground">{t('home.storesBody')}</p>
      {q.isError ? (
        <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {stores.map((s) => <StoreFront key={s.id} store={s} onIntent={() => prefetchStore(qc, s)} />)}
            {(q.isPending || reveal.loadingMore) && Array.from({ length: 8 }, (_, i) => <StoreFrontSkeleton key={`sk${i}`} />)}
          </div>
          <div ref={reveal.sentinel} aria-hidden="true" />
          {(clipped || reveal.canMore) && (
            <div className="mt-10 flex justify-center">
              <Button
                variant="outline"
                size="lg"
                disabled={reveal.loadingMore}
                onClick={() => (clipped ? setExpanded(true) : reveal.more())}
              >
                {t('home.moreStores')}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function HowItWorks() {
  const { t } = useTranslation();
  const items = ['browse', 'account', 'checkout'] as const;
  return (
    <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6" aria-labelledby="how-title">
      <h2 id="how-title" className="text-h2">{t('home.howTitle')}</h2>
      <div className="mt-8 grid gap-8 border-t pt-8 md:grid-cols-3 md:gap-10">
        {items.map((k) => (
          <div key={k}>
            <h3 className="font-display text-xl font-semibold">{t(`home.how.${k}.title`)}</h3>
            <p className="mt-2 max-w-[38ch] text-muted-foreground">{t(`home.how.${k}.body`)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function useStoresPages() {
  return useInfiniteQuery({
    queryKey: catalogKeys.stores,
    queryFn: ({ pageParam, signal }) => listStores(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: STALE,
  });
}

export function Component() {
  const q = useStoresPages();
  const first = q.data?.pages[0]?.stores ?? [];
  return (
    <>
      <Hero storeSlug={[...first].sort((a, b) => b.products - a.products)[0]?.slug} />
      <Arcade stores={first.slice(0, 12)} loading={q.isPending} />
      <Facts />
      <NewProducts stores={first} />
      <AllStores q={q} />
      <HowItWorks />
    </>
  );
}
