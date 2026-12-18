// Admin system health: polls /api/admin/health every 5 s (paused while the tab is hidden: TanStack Query does not
// refetch on an interval in the background), keeps the last 60 samples (5 minutes) in memory and draws each
// number's trend as a sparkline. The tenant-violation counter is the video's live proof: it rises while
// backend/scripts/isolation-proof.ts runs (spec §12.5), so it is highlighted and flashes when it moves.
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Pause } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { adminKeys, health } from '@/api/admin';
import type { Health } from '@/api/types';
import { KEEP, POLL_MS, pushSample, uptime, type Sample } from '@/lib/health';
import { Sparkline } from '@/components/admin/Sparkline';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { Skeleton } from '@/components/ui/skeleton';
import { useLastTiming } from '@/hooks/useLastTiming';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

type Counter = keyof Health['counters'];
const COUNTERS: Counter[] = ['tenantViolationAttempts', 'queryTimeouts', 'txRetries', 'loginFailures'];

function Tile({ label, children, foot, trend, step, className, block }: { label: string; children: ReactNode; foot?: ReactNode; trend?: number[]; step?: boolean; className?: string; block?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-3 rounded-store border bg-card p-5', className)} aria-label={label} data-block={block}>
      <h2 className="text-sm text-muted-foreground">{label}</h2>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">{children}</div>
        {trend && <Sparkline values={trend} step={step} className="h-8 w-[120px] shrink-0" />}
      </div>
      {foot && <div className="text-xs text-muted-foreground">{foot}</div>}
    </section>
  );
}

/** Latency as a meter: the bar fills to 500 ms; under 150 ms reads good, under 400 ms slow, above that high. */
function Latency({ ms, ok }: { ms: number; ok: boolean }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const level = !ok ? 'down' : ms < 150 ? 'good' : ms < 400 ? 'slow' : 'high';
  return (
    <div className="flex flex-col gap-2">
      <span className="font-display text-[1.75rem] leading-none font-semibold whitespace-nowrap" dir="ltr">
        {formatNumber(Math.round(ms * 10) / 10, lang)} <span className="text-base font-medium text-muted-foreground">ms</span>
      </span>
      <div className="h-1.5 w-40 rounded-full bg-muted" role="meter" aria-valuemin={0} aria-valuemax={500} aria-valuenow={Math.min(500, ms)} aria-label={t(`admin.hl.level.${level}`)}>
        <div className={cn('h-full rounded-full', level === 'good' ? 'bg-success' : level === 'slow' ? 'bg-warning' : 'bg-destructive')} style={{ width: `${Math.min(100, (ms / 500) * 100)}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{t(`admin.hl.level.${level}`)}</span>
    </div>
  );
}

function CounterTile({ name, samples }: { name: Counter; samples: Sample[] }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const values = samples.map((s) => s.counters[name]);
  const now = values.at(-1) ?? 0;
  const delta = now - (values[0] ?? now);
  const prev = useRef(now);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (now > prev.current) {
      setFlash(true);
      const id = setTimeout(() => setFlash(false), 1200);
      prev.current = now;
      return () => clearTimeout(id);
    }
    prev.current = now;
  }, [now]);
  const hot = name === 'tenantViolationAttempts';
  return (
    <Tile
      label={t(`admin.hl.counter.${name}`)}
      trend={values}
      step
      block={`counter-${name}`}
      className={cn(hot && 'border-admin/40', flash && 'ring-2 ring-admin transition-shadow')}
      foot={delta > 0 ? t('admin.hl.since', { n: formatNumber(delta, lang) }) : t('admin.hl.flat')}
    >
      <span className={cn('num block font-display text-[2rem] leading-none font-semibold', hot && 'text-admin')} data-value={now} aria-live={hot ? 'polite' : undefined}>
        {formatNumber(now, lang)}
      </span>
    </Tile>
  );
}

export function Component() {
  const { t } = useTranslation();
  const lang = useLocale();
  useTitle(t('admin.health'));
  const ms = useLastTiming('/admin/health');
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  const q = useQuery({
    queryKey: adminKeys.health,
    queryFn: ({ signal }) => health(signal),
    refetchInterval: visible ? POLL_MS : false,
    refetchIntervalInBackground: false,
    staleTime: 0,
  });
  const [samples, setSamples] = useState<Sample[]>([]);
  useEffect(() => {
    if (q.data) setSamples((l) => pushSample(l, q.data, q.dataUpdatedAt));
  }, [q.data, q.dataUpdatedAt]);
  const h = q.data;
  const pool = h?.db.pool ?? {};
  const ok = h?.status === 'ok';

  return (
    <MerchantPage
      title={t('admin.health')}
      lede={t('admin.hl.lede', { s: POLL_MS / 1000, n: KEEP })}
      ms={ms}
      actions={
        h && (
          <span className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold', ok ? 'bg-success/14 text-success' : 'bg-warning/18 text-foreground')} data-status={h.status}>
            {ok ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
            {t(`admin.hl.status.${ok ? 'ok' : 'degraded'}`)}
          </span>
        )
      }
    >
      <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {visible ? (
          <span className="inline-flex items-center gap-1.5" data-samples={samples.length}>
            <Activity className={cn('size-4 text-success', q.isFetching && 'animate-pulse')} />
            {t('admin.hl.live', { n: formatNumber(samples.length, lang) })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5"><Pause className="size-4" />{t('admin.hl.paused')}</span>
        )}
        {h && <span>{t('admin.hl.uptime', { v: uptime(h.uptimeS, t) })}</span>}
      </p>

      {q.isError && !h ? (
        <div className="mt-6"><ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} /></div>
      ) : !h ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-36 w-full rounded-store" />)}</div>
      ) : (
        <>
          <h2 className="mt-8 mb-3 text-base font-semibold">{t('admin.hl.counters')}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {COUNTERS.map((c) => <CounterTile key={c} name={c} samples={samples} />)}
          </div>

          <h2 className="mt-8 mb-3 text-base font-semibold">{t('admin.hl.deps')}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label={t('admin.hl.db')} trend={samples.map((s) => s.dbMs)} block="db">
              <Latency ms={h.db.ms} ok={h.db.ok} />
            </Tile>
            <Tile label={t('admin.hl.redis')} trend={samples.map((s) => s.redisMs)} block="redis">
              <Latency ms={h.redis.ms} ok={h.redis.ok} />
            </Tile>
            <Tile
              label={t('admin.hl.pool')}
              trend={samples.map((s) => s.poolBusy)}
              step
              block="pool"
              foot={t('admin.hl.poolDetail', { open: formatNumber(pool.total ?? 0, lang), free: formatNumber(pool.free ?? 0, lang), queued: formatNumber(pool.queued ?? 0, lang) })}
            >
              <span className="num block font-display text-[1.75rem] leading-none font-semibold" dir="ltr">
                {formatNumber((pool.total ?? 0) - (pool.free ?? 0), lang)}
                <span className="text-base font-medium text-muted-foreground"> / {formatNumber(pool.size ?? 0, lang)}</span>
              </span>
            </Tile>
            <Tile label={t('admin.hl.memory')} trend={samples.map((s) => s.memoryMb)} block="memory" foot={t('admin.hl.memoryNote')}>
              <span className="num block font-display text-[1.75rem] leading-none font-semibold" dir="ltr">
                {formatNumber(h.memoryMb, lang)} <span className="text-base font-medium text-muted-foreground">MB</span>
              </span>
            </Tile>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">{t('admin.hl.note')}</p>
        </>
      )}
    </MerchantPage>
  );
}
