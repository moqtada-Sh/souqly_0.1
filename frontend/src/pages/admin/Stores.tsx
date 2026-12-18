// Admin stores: every store of the platform with its tenant and plan, keyset pages of 50 loaded as the list
// scrolls (infinite: a sentinel row near the end fetches the next page; ~200 stores, so no virtualization).
import { useInfiniteQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { adminKeys, stores as listStores } from '@/api/admin';
import { PlanBadge } from '@/components/admin/PlanBadge';
import { StoreMark } from '@/components/brand/StoreMark';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { Skeleton } from '@/components/ui/skeleton';
import { useLastTiming } from '@/hooks/useLastTiming';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatDate, formatNumber } from '@/lib/format';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

export function Component() {
  const { t } = useTranslation();
  const lang = useLocale();
  useTitle(t('admin.stores'));
  const ms = useLastTiming('/admin/stores');
  const q = useInfiniteQuery({
    queryKey: adminKeys.stores,
    queryFn: ({ pageParam, signal }) => listStores(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 60_000,
  });
  const rows = q.data?.pages.flatMap((p) => p.stores) ?? [];
  const sentinel = useRef<HTMLTableRowElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver((e) => {
      if (e[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage();
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, rows.length]);

  return (
    <MerchantPage
      title={t('admin.stores')}
      lede={q.isSuccess ? t('admin.sto.loaded', { n: formatNumber(rows.length, lang), more: hasNextPage ? '+' : '' }) : undefined}
      ms={q.isSuccess ? ms : undefined}
    >
      <div className="mt-6">
        {q.isError ? (
          <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
        ) : (
          <div className="overflow-x-auto rounded-store border bg-card">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t('admin.sto.store')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('admin.sto.tenant')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('admin.ten.plan')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('admin.sto.currency')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t('admin.sto.created')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.isPending
                  ? Array.from({ length: 10 }, (_, i) => <tr key={i}><td colSpan={5} className="px-4 py-3"><Skeleton className="h-8 w-full" /></td></tr>)
                  : rows.map((s) => (
                      <tr key={s.id} data-store={s.id}>
                        <td className="px-4 py-2.5">
                          <Link to={`/s/${s.slug}`} className="flex items-center gap-3 rounded-control hover:underline">
                            <StoreMark name={s.name} slug={s.slug} size="sm" className="shrink-0" />
                            <span className="min-w-0">
                              <bdi dir="auto" className="bidi-trunc max-w-72 font-medium">{s.name}</bdi>
                              <span className="num block text-xs text-muted-foreground">#{formatNumber(s.id, lang, { useGrouping: false })}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground"><bdi dir="auto" className="bidi-trunc max-w-60">{s.tenant_name}</bdi></td>
                        <td className="px-4 py-2.5"><PlanBadge plan={s.plan} /></td>
                        <td className="num px-4 py-2.5" dir="ltr">{s.currency}</td>
                        <td className="num px-4 py-2.5 text-end text-muted-foreground">{formatDate(s.created_at, lang, { dateStyle: 'medium' })}</td>
                      </tr>
                    ))}
                {hasNextPage && (
                  <tr ref={sentinel}>
                    <td colSpan={5} className="px-4 py-4 text-center text-muted-foreground">
                      <Loader2 className="inline size-4 animate-spin" aria-label={t('admin.sto.loading')} />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </MerchantPage>
  );
}
