// One of my orders: number, status timeline, items, totals and payments.
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { meKeys, myOrder } from '@/api/me';
import { DirIcon } from '@/components/layout/DirIcon';
import { Items, Payments, StatusBadge, Timeline, Totals } from '@/components/orders/OrderBits';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/hooks/useCart';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatDate } from '@/lib/format';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

export function Component() {
  const { t } = useTranslation();
  const lang = useLocale();
  const { orderNumber = '' } = useParams();
  useTitle(orderNumber);
  const q = useQuery({ queryKey: meKeys.order(orderNumber), queryFn: ({ signal }) => myOrder(orderNumber, signal), staleTime: 0 });
  const meQ = useMe();
  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const currency = d?.payments[0]?.currency ?? meQ.data?.store?.currency ?? '';
  const card = 'rounded-store border bg-card p-5';
  return (
    <div className="mx-auto max-w-4xl px-4 pt-8 sm:px-6 sm:pt-12">
      <Link to="/account/orders" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <DirIcon icon={ChevronLeft} className="size-4" />
        {t('nav.orders')}
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="num font-display text-[clamp(1.5rem,7.5vw,2.25rem)] font-bold whitespace-nowrap"><bdi dir="ltr">{orderNumber}</bdi></h1>
        {d && <StatusBadge status={d.order.status} />}
      </div>
      {d ? <p className="mt-1 text-muted-foreground">{t('orders.placedOn', { date: formatDate(d.order.created_at, lang) })}</p> : <Skeleton className="mt-2 h-4 w-48" />}
      <section className={`${card} mt-8`} aria-label={t('orders.timeline')}>
        {d ? <Timeline status={d.order.status} placedAt={d.order.created_at} /> : <Skeleton className="h-14 w-full" />}
      </section>
      <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,1fr)_20rem]">
        <section className={card} aria-labelledby="items-title">
          <h2 id="items-title" className="font-display text-xl font-semibold">{t('orders.items')}</h2>
          {d ? <Items items={d.items} currency={currency} /> : <div className="mt-4 flex flex-col gap-3"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-2/3" /></div>}
        </section>
        <div className="flex flex-col gap-6">
          <section className={card} aria-label={t('checkout.total')}>{d ? <Totals o={d.order} currency={currency} /> : <Skeleton className="h-24 w-full" />}</section>
          <section className={card} aria-labelledby="pay-title">
            <h2 id="pay-title" className="font-display text-xl font-semibold">{t('orders.payments')}</h2>
            {d ? d.payments.length ? <Payments payments={d.payments} /> : <p className="mt-2 text-sm text-muted-foreground">{t('orders.noPayments')}</p> : <Skeleton className="mt-3 h-10 w-full" />}
          </section>
        </div>
      </div>
    </div>
  );
}
