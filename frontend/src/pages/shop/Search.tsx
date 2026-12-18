// Search across every store (/api/search): the 24 cheapest matches, grouped by store in the order the API ranks
// them (cheapest first). The query lives in the URL (?q=), so results can be shared and reloaded.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { catalogKeys, prefetchStore, searchAll, STALE } from '@/api/catalog';
import type { GlobalSearch, StoreSummary } from '@/api/types';
import { StoreMark } from '@/components/brand/StoreMark';
import { storeColor } from '@/components/brand/storeColor';
import { recentSearches, rememberSearch } from '@/components/palette/palette-store';
import { EmptyState } from '@/components/shop/EmptyState';
import { ProductTile, ProductTileSkeleton } from '@/components/shop/ProductTile';
import { SearchField } from '@/components/shop/SearchField';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatNumber } from '@/lib/format';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

type Hit = GlobalSearch['products'][number];
const GRID = 'grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4';

function group(hits: Hit[]): { store: StoreSummary; items: Hit[] }[] {
  const m = new Map<number, { store: StoreSummary; items: Hit[] }>();
  for (const h of hits) {
    const g = m.get(h.store.id) ?? { store: h.store, items: [] };
    g.items.push(h);
    m.set(h.store.id, g);
  }
  return [...m.values()];
}

function StoreGroup({ store, items }: { store: StoreSummary; items: Hit[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  return (
    <section className="border-t pt-8" aria-label={store.name} style={{ '--store': storeColor(store.slug) } as CSSProperties}>
      <Link to={`/s/${store.slug}`} onPointerEnter={() => prefetchStore(qc, store)} className="group inline-flex max-w-full items-center gap-3 rounded-control">
        <StoreMark name={store.name} slug={store.slug} size="sm" />
        <span className="truncate font-display text-xl font-semibold group-hover:underline group-hover:underline-offset-4" dir="auto">{store.name}</span>
        <span className="num text-sm text-muted-foreground" dir="ltr">{store.currency}</span>
      </Link>
      <p className="sr-only">{t('search.inStore', { count: items.length })}</p>
      <div className={`${GRID} mt-6`}>
        {items.map((p) => <ProductTile key={p.id} product={p} store={store} showStore={false} />)}
      </div>
    </section>
  );
}

function Results({ term }: { term: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const q = useQuery({ queryKey: catalogKeys.search(term), queryFn: ({ signal }) => searchAll(term, signal), staleTime: STALE });
  const groups = useMemo(() => group(q.data?.products ?? []), [q.data]);
  useEffect(() => {
    if (q.isSuccess) rememberSearch(term);
  }, [q.isSuccess, term]);

  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  if (q.isPending)
    return (
      <>
        <Skeleton className="mt-8 h-5 w-72" />
        <div className="mt-10 flex flex-col gap-12">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="border-t pt-8">
              <Skeleton className="h-8 w-56" />
              <div className={`${GRID} mt-6`}>{Array.from({ length: 4 }, (_, k) => <ProductTileSkeleton key={k} />)}</div>
            </div>
          ))}
        </div>
      </>
    );
  const n = q.data.products.length;
  if (n === 0) return <EmptyState title={t('palette.noResults', { q: term })} body={t('search.noResultsBody')} />;
  return (
    <>
      <p className="mt-8 text-muted-foreground" aria-live="polite">
        {t('search.summary', { count: n, n: formatNumber(n, lang), stores: formatNumber(groups.length, lang) })}
      </p>
      <div className="mt-8 flex flex-col gap-14">
        {groups.map((g) => <StoreGroup key={g.store.id} store={g.store} items={g.items} />)}
      </div>
    </>
  );
}

export function Component() {
  const { t } = useTranslation();
  const [sp, setSp] = useSearchParams();
  const term = (sp.get('q') ?? '').trim();
  const ok = term.length >= 2;
  useTitle(ok ? t('search.titleFor', { q: term }) : t('nav.search'));
  const recent = recentSearches();
  const go = (v: string) => setSp(v ? { q: v } : {});

  return (
    <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 sm:pt-14">
      <h1 className="text-h2">{ok ? t('search.titleFor', { q: term }) : t('search.title')}</h1>
      <SearchField
        value={term}
        onSubmit={go}
        size="lg"
        label={t('home.searchLabel')}
        placeholder={t('home.searchPlaceholder')}
        submitLabel={t('home.searchButton')}
        className="mt-6 max-w-2xl"
      />
      {ok ? (
        <Results term={term} />
      ) : (
        <div className="mt-10">
          {term.length === 1 && <p className="text-muted-foreground">{t('palette.minChars')}</p>}
          {recent.length > 0 && (
            <>
              <h2 className="font-display text-xl font-semibold">{t('palette.recent')}</h2>
              <div className="mt-4 flex flex-wrap gap-2">
                {recent.map((r) => (
                  <button key={r} type="button" onClick={() => go(r)} className="h-9 rounded-control border bg-card px-3.5 text-sm hover:border-foreground/40" dir="auto">
                    {r}
                  </button>
                ))}
              </div>
            </>
          )}
          {recent.length === 0 && term.length === 0 && <p className="text-muted-foreground">{t('search.hint')}</p>}
        </div>
      )}
    </div>
  );
}
