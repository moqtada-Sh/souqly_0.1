// Merchant customers: newest first, keyset pages of 50 loaded as the list scrolls (infinite scroll). Big stores
// have tens of thousands of customers, so the rows are virtualized against the window (spec §8: above 200 rows):
// the DOM holds only what is on screen plus a small overscan.
import { useInfiniteQuery } from '@tanstack/react-query';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { customers as listCustomers, merchantKeys } from '@/api/merchant';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { Skeleton } from '@/components/ui/skeleton';
import { useLastTiming } from '@/hooks/useLastTiming';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatDate, formatNumber } from '@/lib/format';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const ROW = 64;

export function Component() {
  const { t } = useTranslation();
  useTitle(t('merchant.customers'));
  const lang = useLocale();
  const ms = useLastTiming('/merchant/customers');
  const q = useInfiniteQuery({
    queryKey: merchantKeys.customers,
    queryFn: ({ pageParam, signal }) => listCustomers(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 60_000,
  });
  const rows = q.data?.pages.flatMap((p) => p.customers) ?? [];
  const list = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => setOffset(list.current?.offsetTop ?? 0), [q.isSuccess]);
  const v = useWindowVirtualizer({ count: rows.length, estimateSize: () => ROW, overscan: 8, scrollMargin: offset });
  const items = v.getVirtualItems();
  const last = items.at(-1)?.index ?? 0;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  useEffect(() => {
    if (last >= rows.length - 15 && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [last, rows.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  return (
    <MerchantPage
      title={t('merchant.customers')}
      lede={q.isSuccess ? t('merchant.cust.loaded', { n: formatNumber(rows.length, lang), more: hasNextPage ? '+' : '' }) : undefined}
      ms={q.isSuccess ? ms : undefined}
    >
      <div className="mt-6">
        {q.isError ? (
          <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
        ) : q.isSuccess && rows.length === 0 ? (
          <p className="rounded-store border bg-card px-5 py-10 text-center text-muted-foreground">{t('merchant.cust.none')}</p>
        ) : (
          <div className="overflow-hidden rounded-store border bg-card" role="table" aria-label={t('merchant.customers')} aria-rowcount={rows.length}>
            <div role="row" className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] gap-4 border-b bg-muted/50 px-4 py-3 text-xs font-medium text-muted-foreground sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.7fr)_minmax(0,1fr)_auto]">
              <span role="columnheader">{t('merchant.cust.name')}</span>
              <span role="columnheader" className="max-sm:hidden">{t('auth.email')}</span>
              <span role="columnheader">{t('checkout.city')}</span>
              <span role="columnheader" className="text-end">{t('merchant.cust.joined')}</span>
            </div>
            {!q.isSuccess ? (
              Array.from({ length: 10 }, (_, i) => <div key={i} className="border-b px-4 py-4"><Skeleton className="h-5 w-full" /></div>)
            ) : (
              <div ref={list} style={{ height: v.getTotalSize(), position: 'relative' }}>
                {items.map((it) => {
                  const c = rows[it.index]!;
                  return (
                    <div
                      key={c.id}
                      role="row"
                      aria-rowindex={it.index + 1}
                      className="absolute inset-x-0 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] items-center gap-4 border-b px-4 text-sm sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.7fr)_minmax(0,1fr)_auto]"
                      style={{ top: 0, height: ROW, transform: `translateY(${it.start - v.options.scrollMargin}px)` }}
                    >
                      <span role="cell" className="min-w-0">
                        <span className="block font-medium"><bdi dir="auto" className="bidi-trunc">{c.first_name} {c.last_name}</bdi></span>
                        <span className="block truncate text-xs text-muted-foreground sm:hidden" dir="ltr">{c.email}</span>
                      </span>
                      <span role="cell" className="truncate text-muted-foreground max-sm:hidden" dir="ltr">{c.email}</span>
                      <span role="cell" className="min-w-0">{c.city ? <bdi dir="auto" className="bidi-trunc">{c.city}</bdi> : <span className="text-muted-foreground">–</span>}</span>
                      <span role="cell" className="text-end text-xs text-muted-foreground">{formatDate(c.created_at, lang, { dateStyle: 'medium' })}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {isFetchingNextPage && <p className="mt-3 text-center text-sm text-muted-foreground">{t('merchant.cust.loading')}</p>}
      </div>
    </MerchantPage>
  );
}
