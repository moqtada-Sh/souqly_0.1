// Order placed: under a Hebron arch, a check that draws itself once while saffron stars spring out of it (only on
// arrival, and not with reduced motion), the order number in big tabular digits, what happens next, and the summary. The data
// comes from the checkout answer (router state); after a reload it is read again from GET /api/me/orders/:n.
import { useQuery } from '@tanstack/react-query';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router-dom';
import type { CheckoutResult } from '@/api/checkout';
import { meKeys, myOrder } from '@/api/me';
import { AttemptLog, type Attempt } from '@/components/shop/AttemptLog';
import { StarPattern } from '@/components/brand/Pattern';
import { Items, Payments, StatusBadge, Timeline, Totals } from '@/components/orders/OrderBits';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/hooks/useCart';
import { useHud } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

/** Eight small 8-point stars that spring out of the check once (CSS keyframes `spark`, motion-safe only). */
function Sparks() {
  return (
    <span className="pointer-events-none absolute inset-0" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <svg
          key={i}
          viewBox="-12 -12 24 24"
          className="absolute inset-0 m-auto size-3 opacity-0 motion-safe:animate-[spark_900ms_cubic-bezier(.2,.7,.2,1)_350ms_forwards]"
          style={{ '--a': `${i * 45 + 22}deg`, '--d': `${i % 2 ? 54 : 70}px` } as CSSProperties}
        >
          <rect x="-6" y="-6" width="12" height="12" rx="1" fill={i % 3 ? '#E8A317' : 'hsl(var(--primary))'} />
          <rect x="-6" y="-6" width="12" height="12" rx="1" fill={i % 3 ? '#E8A317' : 'hsl(var(--primary))'} transform="rotate(45)" />
        </svg>
      ))}
    </span>
  );
}

function DrawnCheck() {
  return (
    <svg viewBox="0 0 64 64" className="size-16 text-success" aria-hidden="true">
      <circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="183" strokeDashoffset="183" className="animate-[draw_600ms_ease-out_forwards]" transform="rotate(-90 32 32)" />
      <path d="M20 33l8 8 16-18" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="40" strokeDashoffset="40" className="animate-[draw_350ms_ease-out_450ms_forwards]" />
    </svg>
  );
}

export function Component() {
  const { t } = useTranslation();
  const { orderNumber = '' } = useParams();
  useTitle(t('pages.success'));
  const hud = useHud();
  const state = useLocation().state as { result?: CheckoutResult; key?: string; attempts?: Attempt[] } | null;
  const fromState = state?.result?.order.order_number === orderNumber ? state.result : undefined;
  const q = useQuery({ queryKey: meKeys.order(orderNumber), queryFn: ({ signal }) => myOrder(orderNumber, signal), enabled: !fromState, staleTime: 0 });
  const meQ = useMe();

  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  const data = fromState ?? q.data;
  const currency = fromState?.order.currency ?? data?.payments[0]?.currency ?? meQ.data?.store?.currency ?? '';

  return (
    <div className="mx-auto max-w-2xl px-4 pt-12 sm:px-6 sm:pt-16">
      <div className="relative flex flex-col items-center overflow-hidden rounded-t-door rounded-b-store border bg-card px-5 pt-12 pb-8 text-center text-success">
        <StarPattern size={44} />
        <div className="relative grid size-24 place-items-center rounded-full bg-success/10">
          <Sparks />
          <DrawnCheck />
        </div>
        <h1 className="text-h2 relative mt-6 text-foreground">{t('success.title')}</h1>
        <p className="relative mt-2 max-w-[44ch] text-muted-foreground">{t('success.body')}</p>
        <p className="relative mt-6 text-sm text-muted-foreground">{t('success.number')}</p>
        <p className="num relative text-foreground font-display text-[clamp(1.5rem,8vw,2.75rem)] leading-none font-bold tracking-tight whitespace-nowrap tabular-nums" dir="ltr">{orderNumber}</p>
        {data && <div className="relative mt-4"><StatusBadge status={data.order.status} /></div>}
      </div>
      <section className="mt-6 rounded-store border bg-card p-5" aria-label={t('success.next')}>
        <h2 className="mb-3 text-sm font-semibold">{t('success.next')}</h2>
        {data ? <Timeline status={data.order.status} placedAt={data.order.created_at} /> : <Skeleton className="h-14 w-full" />}
      </section>
      <section className="mt-10 rounded-store border bg-card p-5" aria-label={t('checkout.summary')}>
        {!data ? (
          <div className="flex flex-col gap-3"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-2/3" /><Skeleton className="h-8 w-40" /></div>
        ) : (
          <>
            <Items items={data.items} currency={currency} />
            <div className="mt-4 border-t pt-4"><Totals o={data.order} currency={currency} /></div>
            {data.payments.length > 0 && <div className="mt-4 border-t pt-1"><Payments payments={data.payments} /></div>}
          </>
        )}
      </section>
      {hud && fromState && (
        <div className="mt-4 flex flex-col gap-3 rounded-control border border-dashed px-4 py-3 text-sm" data-demo="success">
          <p className="text-muted-foreground">
            {t('success.replayed', { value: fromState.replayed ? 'true' : 'false' })} · <code className="font-mono text-xs" dir="ltr">{state?.key}</code>
          </p>
          <AttemptLog attempts={state?.attempts ?? []} />
        </div>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild><Link to={`/account/orders/${encodeURIComponent(orderNumber)}`}>{t('success.track')}</Link></Button>
        {meQ.data?.store && <Button asChild variant="outline"><Link to={`/s/${meQ.data.store.slug}`}>{t('success.keepShopping')}</Link></Button>}
      </div>
    </div>
  );
}
