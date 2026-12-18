// Admin GMV report: 30 whole UTC days ending with `until` (default: the end of the dataset), one currency at a
// time (the platform has 10; GMV is never summed across them). Totals as tiles, then two charts that share the
// days: GMV and orders (two measures, two charts, never two axes). URL state: ?currency=ILS&until=2026-09-12.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { adminKeys, dailyReport } from '@/api/admin';
import { Kpi } from '@/components/merchant/Kpi';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { MsBadge } from '@/components/merchant/Pager';
import { TableView } from '@/components/merchant/TableView';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { cents, formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const DailySalesChart = lazy(() => import('@/components/merchant/DailySalesChart'));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function Component() {
  const { t } = useTranslation();
  const lang = useLocale();
  useTitle(t('admin.report'));
  const [sp, setSp] = useSearchParams();
  const currency = /^[A-Z]{3}$/.test(sp.get('currency') ?? '') ? sp.get('currency')! : undefined;
  const until = DATE.test(sp.get('until') ?? '') ? sp.get('until')! : undefined;
  const set = (k: string, v: string | undefined) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      if (v) n.set(k, v);
      else n.delete(k);
      return n;
    });

  const q = useQuery({
    queryKey: adminKeys.report({ until, currency }),
    queryFn: ({ signal }) => dailyReport({ until, currency }, signal),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const r = q.data;
  const cur = r?.currency ?? currency ?? '';
  const days = (r?.days ?? []).map((d) => ({ d: d.d, revenue: cents(d.gmv) / 100, orders: Number(d.orders) }));
  const gmv = days.reduce((s, d) => s + d.revenue, 0);
  const orders = days.reduce((s, d) => s + d.orders, 0);
  const compact = (n: number) => formatNumber(n, lang, { notation: 'compact', maximumFractionDigits: 1 });
  const money = (n: number) => `${cur} ${n >= 100_000 ? compact(n) : formatNumber(n, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const whole = (n: number) => formatNumber(Math.round(n), lang);
  const stores = r?.currencies.find((c) => c.currency === cur)?.stores;

  return (
    <MerchantPage
      title={t('admin.report')}
      lede={r ? t('admin.rep.window', { since: formatDate(r.since, lang, { dateStyle: 'medium' }), until: formatDate(r.until, lang, { dateStyle: 'medium' }) }) : ' '}
      ms={r?.ms}
      actions={
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t('admin.rep.until')}</span>
          <Input type="date" dir="ltr" className="h-10 w-40" value={until ?? r?.until.slice(0, 10) ?? ''} max="2026-12-31" onChange={(e) => set('until', DATE.test(e.target.value) ? e.target.value : undefined)} />
        </label>
      }
    >
      {q.isError ? (
        <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="mt-6 flex gap-1 overflow-x-auto rounded-control bg-muted p-1" role="radiogroup" aria-label={t('admin.rep.currency')}>
            {(r?.currencies ?? []).map((c) => (
              <button
                key={c.currency}
                type="button"
                role="radio"
                aria-checked={c.currency === cur}
                onClick={() => set('currency', c.currency)}
                className={cn('flex shrink-0 items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-sm font-medium transition-colors', c.currency === cur ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground')}
              >
                <span className="num" dir="ltr">{c.currency}</span>
                <span className="num text-xs text-muted-foreground">{formatNumber(Number(c.stores), lang)}</span>
              </button>
            ))}
            {!r && Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-8 w-16 shrink-0" />)}
          </div>

          <div className={cn('mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4', q.isPlaceholderData && 'opacity-60')}>
            <Kpi label={t('admin.rep.gmv', { currency: cur })} value={r ? gmv : null} format={money} />
            <Kpi label={t('admin.rep.orders')} value={r ? orders : null} format={whole} />
            <Kpi label={t('admin.rep.aov')} value={r ? (orders ? gmv / orders : 0) : null} format={money} />
            <Kpi label={t('admin.rep.stores')} value={stores === undefined ? null : Number(stores)} format={whole} />
          </div>

          <section className={cn('mt-5 rounded-store border bg-card p-5', q.isPlaceholderData && 'opacity-60')} aria-label={t('admin.rep.chart', { currency: cur })}>
            <header className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold">{t('admin.rep.chart', { currency: cur })}</h2>
              <MsBadge ms={r?.ms} />
            </header>
            {!r ? (
              <Skeleton className="h-64 w-full" />
            ) : days.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">{t('admin.rep.empty')}</p>
            ) : (
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <DailySalesChart data={days} currency={cur} label={t('admin.rep.chart', { currency: cur })} />
                <h3 className="mt-6 mb-2 text-sm font-medium text-muted-foreground">{t('admin.rep.ordersChart')}</h3>
                <DailySalesChart data={days} currency={cur} metric="orders" height="h-36" label={t('admin.rep.ordersChart')} />
                <TableView
                  label={t('admin.rep.chart', { currency: cur })}
                  head={[t('admin.rep.day'), t('admin.rep.orders'), t('admin.rep.gmv', { currency: cur })]}
                  rows={days.map((d) => [formatDate(`${d.d} 00:00:00`, lang, { dateStyle: 'medium' }), whole(d.orders), formatNumber(d.revenue, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })])}
                />
              </Suspense>
            )}
          </section>
          <p className="mt-4 text-xs text-muted-foreground">{t('admin.rep.note')}</p>
        </>
      )}
    </MerchantPage>
  );
}
