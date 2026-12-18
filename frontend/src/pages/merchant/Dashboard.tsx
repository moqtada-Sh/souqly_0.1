// Merchant dashboard: the window is the last 30 days ending at the store's newest order (asOf). Six fast blocks
// in one request, each card showing its own server time; the funnel (events scan) is a second request with its
// own skeleton. Visuals follow the data-viz checks: stat tiles for the four headline numbers, one-series area
// for daily revenue (lazy Recharts chunk), single-hue bar lists for top products and the funnel, a tall
// segmented bar for the payment mix (part-to-whole; the light steps are under 3:1 on white, so names and
// shares are printed in the legend), and a table view behind every chart.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { lazy, Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { adjustStock, dashboard, funnel, merchantKeys } from '@/api/merchant';
import type { Dashboard, Provider } from '@/api/types';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { MsBadge } from '@/components/merchant/Pager';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/hooks/useCart';
import { useCountUp } from '@/hooks/useCountUp';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { errorMessage } from '@/lib/errors';
import { cents, formatDate, formatNumber, type Locale } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const DailySalesChart = lazy(() => import('@/components/merchant/DailySalesChart'));
const PROVIDERS: Provider[] = ['card', 'paypal', 'wallet', 'cod', 'bank_transfer'];
const FUNNEL = ['page_view', 'product_view', 'add_to_cart', 'checkout_started', 'order_placed'] as const;

const num = (v: number | string | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const compact = (n: number, l: Locale) => formatNumber(n, l, { notation: 'compact', maximumFractionDigits: 1 });

function Card({ title, ms, children, className, action, block }: { title: string; ms?: number; children: ReactNode; className?: string; action?: ReactNode; block?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-store border bg-card p-5', className)} aria-label={title} data-block={block}>
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        <div className="flex items-center gap-2">
          {action}
          <MsBadge ms={ms} />
        </div>
      </header>
      {children}
    </section>
  );
}

/** "Show as table": the accessible twin of a chart (values without hovering). */
function TableView({ label, head, rows }: { label: string; head: string[]; rows: (string | number)[][] }) {
  const { t } = useTranslation();
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{t('merchant.dash.table')}</summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-control border">
        <table className="w-full text-xs">
          <caption className="sr-only">{label}</caption>
          <thead className="bg-muted/50"><tr>{head.map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr></thead>
          <tbody className="num divide-y">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={cn('px-3 py-1.5', j > 0 && 'text-end')}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

function Kpi({ label, value, format, ms }: { label: string; value: number | null; format: (n: number) => string; ms?: number }) {
  const v = useCountUp(value);
  return (
    <div className="flex flex-col gap-3 rounded-store border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        <MsBadge ms={ms} />
      </div>
      {v === null ? <Skeleton className="h-9 w-32" /> : <span className="font-display text-[2rem] leading-none font-semibold tracking-tight" dir="ltr">{format(v)}</span>}
    </div>
  );
}

function Kpis({ d, currency }: { d: Dashboard['blocks']; currency: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const k = d?.kpis;
  const money = (n: number) => `${currency} ${n >= 100_000 ? compact(n, lang) : formatNumber(n, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const whole = (n: number) => formatNumber(Math.round(n), lang);
  return (
    <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Kpi label={t('merchant.dash.revenue')} value={k ? num(k.data.revenue) : null} format={money} ms={k?.ms} />
      <Kpi label={t('merchant.dash.orders')} value={k ? num(k.data.orders) : null} format={whole} ms={k?.ms} />
      <Kpi label={t('merchant.dash.aov')} value={k ? num(k.data.aov) : null} format={money} ms={k?.ms} />
      <Kpi label={t('merchant.dash.activeCustomers')} value={d ? num(d.activeCustomers.data.customers) : null} format={whole} ms={d?.activeCustomers.ms} />
    </div>
  );
}

function PaymentMix({ rows, ms, currency }: { rows: NonNullable<Dashboard['blocks']>['paymentMix']['data']; ms: number; currency: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const by = new Map<Provider, { n: number; amount: number; failed: number }>();
  for (const r of rows) {
    const e = by.get(r.provider) ?? { n: 0, amount: 0, failed: 0 };
    if (r.status === 'failed') e.failed += num(r.n);
    else {
      e.n += num(r.n);
      e.amount += cents(r.amount) / 100;
    }
    by.set(r.provider, e);
  }
  const total = [...by.values()].reduce((s, e) => s + e.n, 0);
  const parts = PROVIDERS.map((p, i) => ({ p, i, ...(by.get(p) ?? { n: 0, amount: 0, failed: 0 }) }));
  const pct = (n: number) => formatNumber(total ? n / total : 0, lang, { style: 'percent', maximumFractionDigits: 0 });
  return (
    <Card title={t('merchant.dash.paymentMix')} ms={ms}>
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">{t('merchant.dash.noData')}</p>
      ) : (
        <>
          <div className="flex h-7 w-full gap-0.5" role="img" aria-label={parts.filter((x) => x.n).map((x) => `${t(`checkout.provider.${x.p}`)} ${pct(x.n)}`).join(', ')}>
            {parts.filter((x) => x.n > 0).map((x) => (
              <div
                key={x.p}
                className="flex min-w-0 items-center overflow-hidden rounded-[4px] px-2 text-xs font-semibold text-[#191919]"
                style={{ flexGrow: x.n, flexBasis: 0, background: `var(--viz-${x.i + 1})` }}
                title={`${t(`checkout.provider.${x.p}`)} · ${pct(x.n)}`}
              >
                {x.n / total >= 0.12 && <span className="num" dir="ltr">{pct(x.n)}</span>}
              </div>
            ))}
          </div>
          <ul className="mt-4 flex flex-col gap-2 text-sm">
            {parts.map((x) => (
              <li key={x.p} className="flex items-center gap-2.5">
                <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: `var(--viz-${x.i + 1})` }} aria-hidden="true" />
                <span className="flex-1">{t(`checkout.provider.${x.p}`)}</span>
                <span className="num text-muted-foreground" dir="ltr">{formatNumber(x.n, lang)}</span>
                <span className="num w-12 text-end font-medium" dir="ltr">{pct(x.n)}</span>
              </li>
            ))}
          </ul>
          <TableView
            label={t('merchant.dash.paymentMix')}
            head={[t('merchant.dash.provider'), t('merchant.dash.payments'), t('merchant.dash.amount', { currency }), t('merchant.dash.failed')]}
            rows={parts.map((x) => [t(`checkout.provider.${x.p}`), formatNumber(x.n, lang), formatNumber(x.amount, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), formatNumber(x.failed, lang)])}
          />
        </>
      )}
    </Card>
  );
}

/** One hue, ranked: name, a bar ≤ 24px with a 4px rounded end, the value at its tip. */
function BarList({ rows, label }: { rows: { key: string | number; name: ReactNode; value: number; text: string; note?: ReactNode }[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="flex flex-col gap-3" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <span className="truncate text-sm">{r.name}</span>
          <span className="num text-end text-sm font-medium" dir="ltr">{r.text}</span>
          <div className="col-span-2 h-2.5 rounded-e-[4px] bg-muted">
            <div className="h-full rounded-e-[4px] bg-[var(--viz-1)]" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
          {r.note && <span className="col-span-2 text-xs text-muted-foreground">{r.note}</span>}
        </li>
      ))}
    </ol>
  );
}

function Funnel() {
  const { t } = useTranslation();
  const lang = useLocale();
  const q = useQuery({ queryKey: merchantKeys.funnel, queryFn: ({ signal }) => funnel(signal), staleTime: 60_000, retry: false });
  const counts = new Map((q.data?.funnel ?? []).map((f) => [f.event_type, num(f.n)]));
  const rows = FUNNEL.map((e, i) => {
    const n = counts.get(e) ?? 0;
    const prev = i ? counts.get(FUNNEL[i - 1]!) ?? 0 : 0;
    return {
      key: e,
      name: t(`merchant.dash.stage.${e}`),
      value: n,
      text: formatNumber(n, lang),
      note: i && prev ? t('merchant.dash.fromPrev', { pct: formatNumber(n / prev, lang, { style: 'percent', maximumFractionDigits: 1 }) }) : undefined,
    };
  });
  return (
    <Card title={t('merchant.dash.funnel')} ms={q.data?.ms} block={q.data ? 'funnel-loaded' : 'funnel'} action={q.isFetching && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t('merchant.dash.loading')} />}>
      <p className="-mt-2 mb-4 text-xs text-muted-foreground">{t('merchant.dash.funnelWindow')}</p>
      {q.isError ? (
        <div className="text-sm">
          <p className="text-muted-foreground">{errorMessage(q.error, t)}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void q.refetch()}>{t('common.retry')}</Button>
        </div>
      ) : !q.data ? (
        <div className="flex flex-col gap-4">{FUNNEL.map((e) => <Skeleton key={e} className="h-8 w-full" />)}</div>
      ) : (
        <>
          <BarList rows={rows} label={t('merchant.dash.funnel')} />
          <TableView label={t('merchant.dash.funnel')} head={[t('merchant.dash.stageLabel'), t('merchant.dash.events')]} rows={rows.map((r) => [String(r.name), r.text])} />
        </>
      )}
    </Card>
  );
}

function LowStock({ rows, ms }: { rows: NonNullable<Dashboard['blocks']>['lowStock']['data']; ms: number }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (id: number) => adjustStock(id, 10),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: merchantKeys.dashboard });
      const prev = qc.getQueryData<Dashboard>(merchantKeys.dashboard);
      qc.setQueryData<Dashboard>(merchantKeys.dashboard, (d) =>
        d?.blocks ? { ...d, blocks: { ...d.blocks, lowStock: { ...d.blocks.lowStock, data: d.blocks.lowStock.data.map((r) => (r.id === id ? { ...r, stock_qty: r.stock_qty + 10 } : r)) } } } : d,
      );
      return { prev };
    },
    onError: (e, _id, c) => {
      if (c?.prev) qc.setQueryData(merchantKeys.dashboard, c.prev);
      toast.error(errorMessage(e, t));
    },
    onSuccess: (r) => {
      toast.success(t('merchant.dash.restocked', { title: r.product.title, n: formatNumber(r.product.stock_qty, lang) }));
      void qc.invalidateQueries({ queryKey: merchantKeys.productsAll });
    },
  });
  return (
    <Card title={t('merchant.dash.lowStock')} ms={ms} action={<Link to="/merchant/products?low=1" className="text-xs text-primary hover:underline">{t('merchant.dash.allLow')}</Link>}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('merchant.dash.noLow')}</p>
      ) : (
        <ul className="-my-2 divide-y">
          {rows.slice(0, 8).map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium"><bdi>{r.title}</bdi></p>
                <p className="num text-xs text-muted-foreground" dir="ltr">{r.sku}</p>
              </div>
              <span className={cn('num text-sm font-semibold', r.stock_qty === 0 ? 'text-tatreez' : 'text-foreground')}>
                {r.stock_qty === 0 ? t('product.soldOut') : t('merchant.dash.left', { n: formatNumber(r.stock_qty, lang) })}
              </span>
              <Button variant="outline" size="sm" disabled={m.isPending && m.variables === r.id} onClick={() => m.mutate(r.id)} aria-label={t('merchant.dash.restock', { title: r.title })}>
                <Plus className="size-3.5" />10
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function Component() {
  const { t } = useTranslation();
  useTitle(t('merchant.dashboard'));
  const lang = useLocale();
  const store = useMe().data?.store;
  const currency = store?.currency ?? '';
  const q = useQuery({ queryKey: merchantKeys.dashboard, queryFn: ({ signal }) => dashboard(signal), staleTime: 60_000 });
  const d = q.data;
  const b = d?.blocks ?? null;

  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  const lede = d?.asOf ? t('merchant.dash.window', { since: formatDate(d.since!, lang, { dateStyle: 'medium' }), asOf: formatDate(d.asOf, lang, { dateStyle: 'medium' }) }) : undefined;
  if (d && !b) {
    return (
      <MerchantPage title={t('merchant.dashboard')}>
        <p className="mt-8 rounded-store border bg-card px-5 py-10 text-center text-muted-foreground">{t('merchant.dash.empty')}</p>
      </MerchantPage>
    );
  }
  const days = (b?.dailySales.data ?? []).map((r) => ({ d: String(r.d).slice(0, 10), revenue: cents(r.revenue) / 100, orders: num(r.orders) }));
  const top = (b?.topProducts.data ?? []).map((p) => ({
    key: p.product_id,
    name: <bdi>{p.title}</bdi>,
    value: cents(p.revenue) / 100,
    text: `${currency} ${compact(cents(p.revenue) / 100, lang)}`,
    note: t('merchant.dash.units', { n: formatNumber(num(p.units), lang) }),
  }));
  return (
    <MerchantPage title={t('merchant.dashboard')} lede={lede ?? <Skeleton className="h-4 w-72" />} ms={d?.totalMs}>
      <Kpis d={b} currency={currency} />
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title={t('merchant.dash.dailySales', { currency })} ms={b?.dailySales.ms} className="lg:col-span-2">
          {b ? (
            <>
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <DailySalesChart data={days} currency={currency} label={t('merchant.dash.dailySales', { currency })} />
              </Suspense>
              <TableView
                label={t('merchant.dash.dailySales', { currency })}
                head={[t('merchant.dash.day'), t('merchant.dash.orders'), t('merchant.dash.revenue')]}
                rows={days.map((x) => [formatDate(`${x.d} 00:00:00`, lang, { dateStyle: 'medium' }), formatNumber(x.orders, lang), formatNumber(x.revenue, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })])}
              />
            </>
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </Card>
        {b ? <PaymentMix rows={b.paymentMix.data} ms={b.paymentMix.ms} currency={currency} /> : <Card title={t('merchant.dash.paymentMix')}><Skeleton className="h-40 w-full" /></Card>}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title={t('merchant.dash.topProducts')} ms={b?.topProducts.ms}>
          {b ? top.length ? <BarList rows={top} label={t('merchant.dash.topProducts')} /> : <p className="text-sm text-muted-foreground">{t('merchant.dash.noData')}</p> : <Skeleton className="h-56 w-full" />}
        </Card>
        <Funnel />
        {b ? <LowStock rows={b.lowStock.data} ms={b.lowStock.ms} /> : <Card title={t('merchant.dash.lowStock')}><Skeleton className="h-56 w-full" /></Card>}
      </div>
      <p className="mt-6 text-xs text-muted-foreground">{t('merchant.dash.note')}</p>
    </MerchantPage>
  );
}
