// My orders: newest first, 20 a page (cursor), "load more" with the next page prefetched near the end.
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { meKeys, myOrder, myOrders } from '@/api/me';
import { NoOrdersArt } from '@/components/brand/Illustrations';
import { DirIcon } from '@/components/layout/DirIcon';
import { StatusBadge } from '@/components/orders/OrderBits';
import { EmptyState } from '@/components/shop/EmptyState';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/hooks/useCart';
import { usePagedReveal } from '@/hooks/usePagedReveal';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatDate } from '@/lib/format';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

export function Component() {
  const { t } = useTranslation();
  useTitle(t('nav.orders'));
  const lang = useLocale();
  const qc = useQueryClient();
  const meQ = useMe();
  const currency = meQ.data?.store?.currency ?? '';
  const q = useInfiniteQuery({
    queryKey: meKeys.orders,
    queryFn: ({ pageParam, signal }) => myOrders(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });
  const reveal = usePagedReveal(q);
  const rows = reveal.pages.flatMap((p) => p.orders);
  const prefetch = (n: string) => void qc.prefetchQuery({ queryKey: meKeys.order(n), queryFn: ({ signal }) => myOrder(n, signal), staleTime: 30_000 });

  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 sm:px-6 sm:pt-12">
      <h1 className="text-h2">{t('nav.orders')}</h1>
      {meQ.data?.store && <p className="mt-2 text-muted-foreground">{t('orders.inStore', { store: meQ.data.store.name })}</p>}
      <div className="mt-8">
        {q.isError ? (
          <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
        ) : q.isSuccess && rows.length === 0 ? (
          <EmptyState art={<NoOrdersArt className="w-32" />} title={t('orders.emptyTitle')} body={t('orders.emptyBody')}
            action={meQ.data?.store && <Button asChild variant="outline"><Link to={`/s/${meQ.data.store.slug}`}>{t('cart.browse', { store: meQ.data.store.name })}</Link></Button>} />
        ) : (
          <ul className="divide-y overflow-hidden rounded-store border bg-card">
            {rows.map((o) => (
              <li key={o.id}>
                <Link
                  to={`/account/orders/${encodeURIComponent(o.order_number)}`}
                  onPointerEnter={() => prefetch(o.order_number)}
                  onFocus={() => prefetch(o.order_number)}
                  className="flex items-center gap-4 px-4 py-4 hover:bg-muted/50 sm:px-5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="num block font-display text-lg font-semibold"><bdi dir="ltr">{o.order_number}</bdi></span>
                    <span className="text-sm text-muted-foreground">{formatDate(o.created_at, lang, { dateStyle: 'medium' })}</span>
                  </span>
                  <StatusBadge status={o.status} />
                  <Money amount={o.total} currency={currency} className="w-32 justify-end font-semibold max-sm:hidden" />
                  <DirIcon icon={ChevronRight} className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
            {(q.isPending || reveal.loadingMore) &&
              Array.from({ length: 5 }, (_, i) => (
                <li key={`s${i}`} className="flex items-center gap-4 px-5 py-4"><div className="flex-1"><Skeleton className="h-5 w-36" /><Skeleton className="mt-2 h-3 w-24" /></div><Skeleton className="h-6 w-16 rounded-full" /></li>
              ))}
          </ul>
        )}
        <div ref={reveal.sentinel} aria-hidden="true" />
        {reveal.canMore && !q.isPending && (
          <div className="mt-8 flex justify-center"><Button variant="outline" size="lg" disabled={reveal.loadingMore} onClick={reveal.more}>{t('orders.more')}</Button></div>
        )}
      </div>
    </div>
  );
}
