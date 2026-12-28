// Merchant orders: status tabs, one keyset page of 50 at a time, a row opens a side sheet with items, payments
// and ONLY the moves the API lists in `allowed`. A 409 INVALID_TRANSITION (someone else moved the order first)
// shows what is allowed now. The open order lives in the URL (?order=id), so a reload keeps it.
import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Loader2, Undo2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { merchantKeys, order as getOrder, orders as listOrders, setOrderStatus } from '@/api/merchant';
import type { MerchantOrderDetail, OrderStatus } from '@/api/types';
import { DirIcon } from '@/components/layout/DirIcon';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { Pager } from '@/components/merchant/Pager';
import { Items, Payments, StatusBadge, Timeline, Totals } from '@/components/orders/OrderBits';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/ui/money';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/hooks/useCart';
import { useCursorPages } from '@/hooks/useCursorPages';
import { useLastTiming } from '@/hooks/useLastTiming';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const TABS: (OrderStatus | 'all')[] = ['all', 'pending', 'paid', 'fulfilled', 'shipped', 'delivered', 'cancelled', 'refunded'];
const FORWARD: OrderStatus[] = ['paid', 'fulfilled', 'shipped', 'delivered'];

function Actions({ d, onDone }: { d: MerchantOrderDetail; onDone: (r: MerchantOrderDetail) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<OrderStatus | null>(null);
  const [conflict, setConflict] = useState<OrderStatus[] | null>(null);
  const m = useMutation({
    mutationFn: (to: OrderStatus) => setOrderStatus(d.order.id, to),
    onSuccess: (r) => {
      setConfirm(null);
      setConflict(null);
      onDone({ ...d, order: { ...d.order, ...r.order }, allowed: r.allowed });
      void qc.invalidateQueries({ queryKey: merchantKeys.ordersAll });
      void qc.invalidateQueries({ queryKey: merchantKeys.dashboard });
      if (r.change.restocked) void qc.invalidateQueries({ queryKey: merchantKeys.productsAll });
      toast.success(t('merchant.order.moved', { status: t(`status.${r.change.to}`) }), {
        description: r.change.restocked ? t('merchant.order.restocked', { count: r.change.restocked }) : undefined,
      });
    },
    onError: (e) => {
      setConfirm(null);
      if (e instanceof ApiError && e.code === 'INVALID_TRANSITION') {
        const allowed = ((e.details as { allowed?: OrderStatus[] } | undefined)?.allowed ?? []) as OrderStatus[];
        setConflict(allowed);
        void qc.invalidateQueries({ queryKey: merchantKeys.order(d.order.id) });
        return;
      }
      toast.error(errorMessage(e, t));
    },
  });
  const allowed = conflict ?? d.allowed;
  if (allowed.length === 0) return <p className="text-sm text-muted-foreground">{t('merchant.order.final')}</p>;
  const busy = m.isPending;
  return (
    <div className="flex flex-col gap-3">
      {conflict && (
        <p className="rounded-control bg-destructive/8 px-3 py-2.5 text-sm font-medium text-tatreez" role="alert">
          {t('merchant.order.conflict', { allowed: conflict.map((s) => t(`status.${s}`)).join(' · ') || '–' })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {allowed.map((to) => {
          const forward = FORWARD.includes(to);
          const icon = forward ? <DirIcon icon={ArrowRight} className="size-4" /> : to === 'refunded' ? <Undo2 className="size-4" /> : <XCircle className="size-4" />;
          const asking = confirm === to;
          return (
            <Button
              key={to}
              variant={forward ? 'default' : asking ? 'destructive' : 'outline'}
              disabled={busy}
              onClick={() => (forward || asking ? m.mutate(to) : setConfirm(to))}
              data-transition={to}
            >
              {busy && m.variables === to ? <Loader2 className="size-4 animate-spin" /> : icon}
              {asking ? t('merchant.order.confirm', { status: t(`status.${to}`) }) : t(`merchant.order.to.${to}`)}
            </Button>
          );
        })}
      </div>
      {confirm && <p className="text-xs text-muted-foreground">{t('merchant.order.confirmNote')}</p>}
    </div>
  );
}

function OrderSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: merchantKeys.order(id), queryFn: ({ signal }) => getOrder(id, signal), staleTime: 0 });
  const d = q.data;
  const box = 'rounded-store border bg-card p-4';
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={d ? d.order.order_number : t('merchant.orders')} className="w-[min(32rem,100vw)]">
        <div className="p-5">
        {q.isError ? (
          <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
        ) : !d ? (
          <div className="flex flex-col gap-4"><Skeleton className="h-6 w-40" /><Skeleton className="h-28 w-full" /><Skeleton className="h-40 w-full" /></div>
        ) : (
          <div className="flex flex-col gap-5" data-order={d.order.order_number}>
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge status={d.order.status} />
              <span className="text-sm text-muted-foreground">{formatDate(d.order.created_at, lang)}</span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('merchant.order.customer')}</dt>
              <dd className="num font-medium" dir="ltr">#{d.order.customer_id}</dd>
              {d.order.shipping_city && (
                <>
                  <dt className="text-muted-foreground">{t('checkout.shipTo')}</dt>
                  <dd className="font-medium"><bdi>{d.order.shipping_city}{lang === 'ar' ? '، ' : ', '}{t(`countries.${d.order.shipping_country}`, { defaultValue: d.order.shipping_country ?? '' })}</bdi></dd>
                </>
              )}
            </dl>
            <section className={box} aria-label={t('merchant.order.actions')}>
              <h3 className="mb-3 text-sm font-semibold">{t('merchant.order.actions')}</h3>
              <Actions d={d} onDone={(r) => qc.setQueryData(merchantKeys.order(id), r)} />
            </section>
            <section className={box} aria-label={t('orders.timeline')}>
              <Timeline status={d.order.status} placedAt={d.order.created_at} />
            </section>
            <section className={box}>
              <h3 className="text-sm font-semibold">{t('orders.items')} <span className="text-muted-foreground">({formatNumber(d.order.item_count, lang)})</span></h3>
              <Items items={d.items} currency={d.order.currency} />
            </section>
            <section className={box}><Totals o={d.order} currency={d.order.currency} /></section>
            <section className={box}>
              <h3 className="text-sm font-semibold">{t('orders.payments')}</h3>
              {d.payments.length ? <Payments payments={d.payments} /> : <p className="mt-2 text-sm text-muted-foreground">{t('orders.noPayments')}</p>}
            </section>
          </div>
        )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function Component() {
  const { t } = useTranslation();
  useTitle(t('merchant.orders'));
  const lang = useLocale();
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.includes(sp.get('status') as OrderStatus) ? sp.get('status') : 'all') as OrderStatus | 'all';
  const status = tab === 'all' ? null : tab;
  const openId = Number(sp.get('order')) || null;
  const currency = useMe().data?.store?.currency ?? '';
  const pages = useCursorPages(merchantKeys.orders(status), (cursor, signal) => listOrders({ status, cursor }, signal));
  const { q } = pages;
  const ms = useLastTiming('/merchant/orders');
  const rows = q.data?.orders ?? [];
  const set = (k: string, v: string | null) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      if (v === null) n.delete(k);
      else n.set(k, v);
      if (k === 'status') n.delete('order');
      return n;
    });
  const tabCls = 'h-9 shrink-0 rounded-[8px] px-3 text-sm font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-soft hover:text-foreground';

  return (
    <MerchantPage title={t('merchant.orders')} ms={q.isSuccess ? ms : undefined}>
      <Tabs.Root value={tab} onValueChange={(v) => set('status', v === 'all' ? null : v)} className="mt-6">
        <Tabs.List className="flex gap-1 overflow-x-auto rounded-control bg-muted p-1" aria-label={t('merchant.order.filter')}>
          {TABS.map((s) => (
            <Tabs.Trigger key={s} value={s} className={tabCls}>{s === 'all' ? t('merchant.order.all') : t(`status.${s}`)}</Tabs.Trigger>
          ))}
        </Tabs.List>
      </Tabs.Root>

      <div className="mt-5">
        {q.isError ? (
          <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
        ) : q.isSuccess && rows.length === 0 ? (
          <p className="rounded-store border bg-card px-5 py-10 text-center text-muted-foreground">{t('merchant.order.none')}</p>
        ) : (
          <div className={cn('overflow-hidden rounded-store border bg-card', q.isPlaceholderData && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/50 text-start text-xs text-muted-foreground max-sm:hidden">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t('merchant.order.number')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('merchant.order.customer')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('merchant.order.status')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t('checkout.total')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t('merchant.order.placed')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.isPending
                  ? Array.from({ length: 8 }, (_, i) => (
                      <tr key={i}><td colSpan={5} className="px-4 py-3.5"><Skeleton className="h-5 w-full" /></td></tr>
                    ))
                  : rows.map((o) => (
                      <tr
                        key={o.id}
                        className="cursor-pointer hover:bg-muted/50 max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-x-3 max-sm:px-4 max-sm:py-3"
                        onClick={() => set('order', String(o.id))}
                        data-order={o.order_number}
                      >
                        <td className="px-4 py-3 max-sm:p-0">
                          <button type="button" className="num font-semibold hover:underline" onClick={(e) => (e.stopPropagation(), set('order', String(o.id)))}>
                            <bdi dir="ltr">{o.order_number}</bdi>
                          </button>
                        </td>
                        <td className="num px-4 py-3 text-muted-foreground max-sm:hidden" dir="ltr">#{o.customer_id}</td>
                        <td className="px-4 py-3 max-sm:row-span-2 max-sm:self-center max-sm:p-0"><StatusBadge status={o.status} /></td>
                        <td className="px-4 py-3 text-end max-sm:hidden"><Money amount={o.total} currency={currency} className="justify-end font-medium" /></td>
                        <td className="px-4 py-3 text-end text-muted-foreground max-sm:p-0 max-sm:text-start max-sm:text-xs">{formatDate(o.created_at, lang)}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={pages.page} hasPrev={pages.hasPrev} hasNext={pages.hasNext} prev={pages.prev} next={pages.next} busy={q.isFetching} />
      </div>
      {openId && <OrderSheet id={openId} onClose={() => set('order', null)} />}
    </MerchantPage>
  );
}
