// Pieces shared by the success screen and the order pages: status badge, totals, items, payments, timeline.
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OrderItem, OrderStatus, Payment } from '@/api/types';
import { Money } from '@/components/ui/money';
import { useLocale } from '@/hooks/useStores';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

const TONE: Record<OrderStatus, string> = {
  pending: 'bg-accent/20 text-foreground',
  paid: 'bg-primary/12 text-primary',
  fulfilled: 'bg-primary/12 text-primary',
  shipped: 'bg-primary/12 text-primary',
  delivered: 'bg-success/14 text-success',
  cancelled: 'bg-destructive/10 text-tatreez',
  refunded: 'bg-muted text-muted-foreground',
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  const { t } = useTranslation();
  return <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold whitespace-nowrap', TONE[status])}>{t(`status.${status}`)}</span>;
}

export function Totals({ o, currency }: { o: { subtotal: string; shipping_fee: string; discount: string; total: string }; currency: string }) {
  const { t } = useTranslation();
  const row = 'flex justify-between';
  return (
    <dl className="flex flex-col gap-2 text-sm">
      <div className={row}><dt className="text-muted-foreground">{t('cart.subtotal')}</dt><dd><Money amount={o.subtotal} currency={currency} /></dd></div>
      <div className={row}><dt className="text-muted-foreground">{t('checkout.shipping')}</dt><dd><Money amount={o.shipping_fee} currency={currency} /></dd></div>
      {Number(o.discount) !== 0 && (
        <div className={row}><dt className="text-muted-foreground">{t('orders.discount')}</dt><dd><Money amount={o.discount} currency={currency} /></dd></div>
      )}
      <div className="flex items-baseline justify-between border-t pt-3">
        <dt className="font-medium">{t('checkout.total')}</dt>
        <dd><Money amount={o.total} currency={currency} className="font-display text-2xl font-bold" amountClassName="price-mark" /></dd>
      </div>
    </dl>
  );
}

export function Items({ items, currency }: { items: OrderItem[]; currency: string }) {
  const lang = useLocale();
  return (
    <ul className="divide-y">
      {items.map((i) => (
        <li key={i.product_id} className="flex items-center justify-between gap-4 py-3 text-sm">
          <span className="min-w-0">
            <span className="line-clamp-2 font-medium"><bdi>{i.title}</bdi></span>
            <span className="num text-muted-foreground" dir="ltr">{formatNumber(i.quantity, lang)} × {currency} {i.unit_price}</span>
          </span>
          <Money amount={i.line_total} currency={currency} className="shrink-0 font-semibold" />
        </li>
      ))}
    </ul>
  );
}

export function Payments({ payments }: { payments: Payment[] }) {
  const { t } = useTranslation();
  const lang = useLocale();
  return (
    <ul className="divide-y text-sm">
      {payments.map((p, k) => (
        <li key={k} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <span className="font-medium">{t(`checkout.provider.${p.provider}`, { defaultValue: p.provider })}</span>
          <span className="text-muted-foreground">{t(`status.${p.status}`, { defaultValue: p.status })} · {formatDate(p.created_at, lang)}</span>
          <Money amount={p.amount} currency={p.currency} className="font-semibold" />
        </li>
      ))}
    </ul>
  );
}

/** placed → paid (or pending) → fulfilled → shipped → delivered; cancelled / refunded end the line. */
export function steps(status: OrderStatus): { key: string; state: 'done' | 'current' | 'todo' | 'stopped' }[] {
  const pay = status === 'pending' ? 'pending' : 'paid';
  const line = ['placed', pay, 'fulfilled', 'shipped', 'delivered'];
  if (status === 'cancelled' || status === 'refunded') {
    return [
      { key: 'placed', state: 'done' },
      { key: status, state: 'stopped' },
    ];
  }
  const at = line.indexOf(status === 'pending' ? 'pending' : status);
  return line.map((k, i) => ({ key: k, state: i < at ? 'done' : i === at ? 'current' : 'todo' }));
}

export function Timeline({ status, placedAt }: { status: OrderStatus; placedAt: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const s = steps(status);
  return (
    <ol className="flex flex-col gap-0 sm:flex-row" aria-label={t('orders.timeline')}>
      {s.map((x, i) => (
        <li key={x.key} className="relative flex flex-1 items-start gap-3 pb-6 sm:flex-col sm:gap-2 sm:pb-0" aria-current={x.state === 'current' ? 'step' : undefined}>
          {i < s.length - 1 && (
            <span
              aria-hidden="true"
              className={cn(
                'absolute start-[13px] top-7 bottom-0 w-0.5 sm:start-7 sm:end-0 sm:top-[13px] sm:bottom-auto sm:h-0.5 sm:w-auto',
                x.state === 'done' ? 'bg-primary' : 'bg-border',
              )}
            />
          )}
          <span
            className={cn(
              'relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-2 bg-background',
              x.state === 'done' && 'border-primary bg-primary text-primary-foreground',
              x.state === 'current' && 'border-primary text-primary ring-4 ring-primary/15',
              x.state === 'stopped' && 'border-destructive bg-destructive text-destructive-foreground',
            )}
          >
            {x.state === 'done' ? <Check className="size-3.5" /> : x.state === 'stopped' ? <X className="size-3.5" /> : <span className={cn('size-2 rounded-full', x.state === 'current' ? 'bg-primary' : 'bg-border')} />}
          </span>
          <span className="flex flex-col">
            <span className={cn('text-sm font-medium', x.state === 'todo' && 'text-muted-foreground')}>{t(`orders.step.${x.key}`)}</span>
            {x.key === 'placed' && <span className="text-xs text-muted-foreground">{formatDate(placedAt, lang)}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
