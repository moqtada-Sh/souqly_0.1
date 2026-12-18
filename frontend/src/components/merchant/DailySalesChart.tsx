// Daily revenue, last 30 days: one series, so no legend (the card title names it). 2px line, a ~10% area wash,
// hairline solid grid, compact Y ticks, a crosshair tooltip (value first, then the date). Recharts lives in this
// lazy chunk only (merchant/admin), never in the shopper's first load. RTL: time runs from the inline start.
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import { useLocale } from '@/hooks/useStores';
import { formatDate, formatNumber } from '@/lib/format';

export interface DayPoint {
  d: string;
  revenue: number;
  orders: number;
}

type Metric = 'revenue' | 'orders';

function Tip({ active, payload, currency, metric }: Partial<TooltipContentProps<number, string>> & { currency: string; metric: Metric }) {
  const lang = useLocale();
  const p = payload?.[0]?.payload as DayPoint | undefined;
  if (!active || !p) return null;
  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="rounded-control border bg-card px-3 py-2 text-sm shadow-soft">
      <p className="flex items-center gap-2 font-semibold">
        <span className="inline-block h-0.5 w-3 rounded bg-[var(--viz-1)]" aria-hidden="true" />
        <span className="num">
          {metric === 'revenue' ? `${currency} ${formatNumber(p.revenue, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : formatNumber(p.orders, lang)}
        </span>
      </p>
      <p className="text-xs text-muted-foreground">
        {formatDate(`${p.d} 00:00:00`, lang, { dateStyle: 'medium' })} ·{' '}
        {metric === 'revenue' ? formatNumber(p.orders, lang) : `${currency} ${formatNumber(p.revenue, lang, { notation: 'compact', maximumFractionDigits: 1 })}`}
      </p>
    </div>
  );
}

/** One series, one axis. `metric` picks revenue (default) or the order count: two measures are two charts, never two axes. */
export default function DailySalesChart({ data, currency, label, metric = 'revenue', height = 'h-64' }: { data: DayPoint[]; currency: string; label: string; metric?: Metric; height?: string }) {
  const lang = useLocale();
  const rtl = lang === 'ar';
  // SVG text anchors follow the page direction, so the plot stays LTR and is mirrored by hand (reversed X axis, Y axis on the far side).
  const compact = (v: number) => formatNumber(v, lang, { notation: 'compact', maximumFractionDigits: 1 });
  return (
    <div dir="ltr" className={`${height} w-full`} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeWidth={1} />
          <XAxis
            dataKey="d"
            reversed={rtl}
            tickLine={false}
            axisLine={{ stroke: 'hsl(var(--border))' }}
            tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
            tickFormatter={(d: string) => formatDate(`${d} 00:00:00`, lang, { day: 'numeric', month: 'short' })}
            minTickGap={28}
          />
          <YAxis
            orientation={rtl ? 'right' : 'left'}
            tickLine={false}
            axisLine={false}
            width={48}
            tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
            tickFormatter={compact}
          />
          <Tooltip content={<Tip currency={currency} metric={metric} />} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeWidth: 1 }} />
          <Area
            type="monotone"
            dataKey={metric}
            stroke="var(--viz-1)"
            strokeWidth={2}
            fill="var(--viz-1)"
            fillOpacity={0.1}
            activeDot={{ r: 4, stroke: 'hsl(var(--card))', strokeWidth: 2, fill: 'var(--viz-1)' }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
