// X1 shard map (admin, read-only): GET /api/admin/shards every 3 s while the tab is visible. Each shard is an arched
// "vault" holding one small tile per store it serves (the store's brand colour). During a move the store's tile turns
// saffron (directory state 'migrating'); at the flip it travels from one vault to the other (FLIP on the Web
// Animations API, skipped with reduced motion). Hover or focus a tile to read the store in the vault's footer.
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Database, Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { adminKeys, shards } from '@/api/admin';
import type { ShardInfo, StorePlacement } from '@/api/types';
import { StarPattern } from '@/components/brand/Pattern';
import { storeColor } from '@/components/brand/storeColor';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { MsBadge } from '@/components/merchant/Pager';
import { Skeleton } from '@/components/ui/skeleton';
import { useLastTiming } from '@/hooks/useLastTiming';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatNumber, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const POLL_MS = 3000;
const FENCE_ORDER = ['active', 'incoming', 'migrating', 'moved'] as const;

function useVisible() {
  const [v, setV] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');
  useEffect(() => {
    const on = () => setV(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return v;
}

/** Tiles that changed shard slide from where they were to where they are now (First, Last, Invert, Play). */
function useFlip(stores: StorePlacement[] | undefined, root: React.RefObject<HTMLElement>) {
  const last = useRef(new Map<number, { shard: number; rect: DOMRect }>());
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !stores) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map<number, { shard: number; rect: DOMRect }>();
    for (const s of stores) {
      const tile = el.querySelector<HTMLElement>(`[data-store-id="${s.storeId}"]`);
      if (!tile) continue;
      const rect = tile.getBoundingClientRect();
      const before = last.current.get(s.storeId);
      if (before && before.shard !== s.shardId && !reduce && tile.animate) {
        const dx = before.rect.left - rect.left;
        const dy = before.rect.top - rect.top;
        tile.animate(
          [
            { transform: `translate(${dx}px, ${dy}px) scale(1.6)`, zIndex: 10 },
            { transform: `translate(${dx / 2}px, ${dy / 2 - 40}px) scale(2.2)`, zIndex: 10, offset: 0.5 },
            { transform: 'translate(0, 0) scale(1)', zIndex: 10 },
          ],
          { duration: 1100, easing: 'cubic-bezier(.2,.7,.2,1)' },
        );
      }
      next.set(s.storeId, { shard: s.shardId, rect });
    }
    last.current = next;
  }, [stores, root]);
}

function Status({ shard }: { shard: ShardInfo }) {
  const { t } = useTranslation();
  const label = !shard.configured ? t('admin.sh.notConfigured') : shard.reachable ? t('admin.sh.reachable') : t('admin.sh.down');
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-semibold',
        shard.reachable ? 'bg-success/14 text-success' : 'bg-destructive/12 text-destructive',
      )}
      data-reachable={shard.reachable}
    >
      <span className={cn('size-2 rounded-full', shard.reachable ? 'bg-success motion-safe:animate-pulse' : 'bg-destructive')} aria-hidden="true" />
      {label}
    </span>
  );
}

function Vault({ shard, stores, query, matches }: { shard: ShardInfo; stores: StorePlacement[]; query: string; matches: Set<number> }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const [focus, setFocus] = useState<StorePlacement | null>(null);
  const count = stores.length;
  const glass = shard.shardId === 0 ? 'hsl(var(--primary))' : 'hsl(var(--accent))';
  return (
    <section
      className="relative flex min-w-0 flex-col overflow-hidden rounded-t-door rounded-b-store border bg-card"
      aria-labelledby={`shard-${shard.shardId}`}
      data-shard={shard.shardId}
      style={{ '--glass': glass } as CSSProperties}
    >
      {/* the arch: a band of the shard's glass colour under the curve, with the 8-point star tiling */}
      <div className="relative h-24 overflow-hidden border-b bg-[color-mix(in_oklab,var(--glass)_10%,transparent)] text-[var(--glass)]">
        <StarPattern size={40} />
        <div className="absolute inset-x-0 bottom-0 h-1 bg-[var(--glass)]" />
        <Database className="absolute inset-0 m-auto size-9" strokeWidth={1.4} aria-hidden="true" />
      </div>

      <div className="flex flex-1 flex-col gap-5 p-5 sm:p-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={`shard-${shard.shardId}`} className="font-display text-2xl font-semibold">
              {t('admin.sh.shard', { id: formatNumber(shard.shardId, lang) })}
            </h2>
            <p className="mt-0.5 font-mono text-xs text-muted-foreground" dir="ltr">
              {shard.name} · {shard.status}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {shard.configured && <MsBadge ms={shard.ms} />}
            <Status shard={shard} />
          </div>
        </header>

        <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
          <div>
            <span className="num block font-display text-[3.25rem] leading-none font-semibold" data-count={count}>
              {formatNumber(count, lang)}
            </span>
            <span className="text-sm text-muted-foreground">{t('admin.stores')}</span>
          </div>
          <dl className="flex flex-wrap gap-1.5" aria-label={t('admin.sh.copies')}>
            {FENCE_ORDER.filter((k) => shard.fence[k]).map((k) => (
              <div
                key={k}
                className={cn(
                  'flex items-baseline gap-1.5 rounded-full border px-2.5 py-1 text-xs',
                  k === 'migrating' && 'border-accent bg-accent/15',
                  k === 'moved' && 'border-dashed',
                )}
                data-fence={k}
              >
                <dt className="text-muted-foreground">{t(`admin.sh.fence.${k}`)}</dt>
                <dd className="num font-semibold">{formatNumber(shard.fence[k] ?? 0, lang)}</dd>
              </div>
            ))}
          </dl>
        </div>

        {count === 0 ? (
          <p className="grid min-h-28 place-items-center rounded-card border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t('admin.sh.empty')}
          </p>
        ) : (
          <ul
            className="grid grid-cols-[repeat(auto-fill,minmax(16px,1fr))] gap-1 sm:grid-cols-[repeat(auto-fill,minmax(20px,1fr))]"
            aria-label={t('admin.sh.stores', { n: formatNumber(count, lang) })}
            onMouseLeave={() => setFocus(null)}
          >
            {stores.map((s) => {
              const moving = s.state !== 'active';
              const hit = query !== '' && matches.has(s.storeId);
              return (
                <li key={s.storeId} className="aspect-square">
                  <button
                    type="button"
                    data-store-id={s.storeId}
                    data-state={s.state}
                    aria-label={`${s.name}, ${t('admin.sh.tip', { id: s.storeId, currency: s.currency, v: s.version })}, ${t(`admin.sh.state.${s.state}`)}`}
                    onMouseEnter={() => setFocus(s)}
                    onFocus={() => setFocus(s)}
                    onBlur={() => setFocus(null)}
                    className={cn(
                      'relative block size-full rounded-[5px] transition-[opacity,transform] duration-200 hover:scale-125 focus-visible:scale-125',
                      query !== '' && !hit && 'opacity-20',
                      hit && 'ring-2 ring-foreground ring-offset-1 ring-offset-card',
                      moving && 'ring-2 ring-accent ring-offset-1 ring-offset-card motion-safe:animate-pulse',
                    )}
                    style={{ background: moving ? 'hsl(var(--accent))' : storeColor(s.slug) }}
                  />
                </li>
              );
            })}
          </ul>
        )}

        <footer className="mt-auto flex min-h-11 items-center gap-3 border-t pt-4 text-sm" aria-live="polite">
          {focus ? (
            <>
              <span className="size-4 shrink-0 rounded-[4px]" style={{ background: storeColor(focus.slug) }} aria-hidden="true" />
              <span className="min-w-0 truncate font-semibold">{focus.name}</span>
              <span className="num shrink-0 text-muted-foreground" dir="ltr">
                #{focus.storeId} · {focus.currency} · v{focus.version}
              </span>
              {focus.state !== 'active' && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">{t(`admin.sh.state.${focus.state}`)}</span>}
            </>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t('admin.sh.idBase')}{' '}
              <span className="num font-mono text-foreground" dir="ltr">{formatNumber(shard.idBase, 'en')}</span>
            </span>
          )}
        </footer>
      </div>
    </section>
  );
}

function Recent({ stores, names }: { stores: StorePlacement[]; names: Map<number, string> }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const moved = stores.filter((s) => s.version > 1).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  return (
    <section className="rounded-store border bg-card p-5 sm:p-6" aria-labelledby="sh-recent">
      <h2 id="sh-recent" className="text-base font-semibold">{t('admin.sh.recent')}</h2>
      {moved.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t('admin.sh.recentNone')}</p>
      ) : (
        <ol className="mt-3 divide-y">
          {moved.map((s) => (
            <li key={s.storeId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm" data-moved={s.storeId}>
              <span className="size-3.5 rounded-[4px]" style={{ background: storeColor(s.slug) }} aria-hidden="true" />
              <span className="font-semibold">{s.name}</span>
              <span className="num text-muted-foreground" dir="ltr">#{s.storeId}</span>
              <ArrowRight className="size-4 text-muted-foreground rtl:rotate-180" aria-hidden="true" />
              <span>{t('admin.sh.moved', { shard: names.get(s.shardId) ?? s.shardId })}</span>
              <span className="ms-auto text-xs text-muted-foreground">{formatRelative(s.updatedAt, lang)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Component() {
  const { t } = useTranslation();
  const lang = useLocale();
  useTitle(t('admin.shards'));
  const ms = useLastTiming('/admin/shards');
  const visible = useVisible();
  const q = useQuery({
    queryKey: adminKeys.shards,
    queryFn: ({ signal }) => shards(signal),
    refetchInterval: visible ? POLL_MS : false,
    refetchIntervalInBackground: false,
    staleTime: 0,
  });
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const d = q.data;
  useFlip(d?.stores, root);

  const matches = useMemo(() => {
    const s = query.trim().toLowerCase().replace(/^#/, '');
    if (!d || !s) return new Set<number>();
    return new Set(d.stores.filter((x) => String(x.storeId) === s || x.name.toLowerCase().includes(s) || x.slug.includes(s)).map((x) => x.storeId));
  }, [d, query]);
  const names = useMemo(() => new Map((d?.shards ?? []).map((s) => [s.shardId, t('admin.sh.shard', { id: formatNumber(s.shardId, lang) })])), [d, t, lang]);

  return (
    <MerchantPage
      title={t('admin.shards')}
      lede={t('admin.sh.lede', { s: POLL_MS / 1000 })}
      ms={ms}
      actions={
        d && (
          <span
            className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold', d.shardingEnabled ? 'bg-primary/12 text-primary' : 'bg-muted text-muted-foreground')}
            data-sharding={d.shardingEnabled ? 'on' : 'off'}
          >
            <Database className="size-4" aria-hidden="true" />
            {t(d.shardingEnabled ? 'admin.sh.flagOn' : 'admin.sh.flagOff')}
          </span>
        )
      }
    >
      {q.isError && !d ? (
        <div className="mt-6"><ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} /></div>
      ) : !d ? (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {[0, 1].map((i) => <Skeleton key={i} className="h-[420px] w-full rounded-t-door rounded-b-store" />)}
        </div>
      ) : (
        <div ref={root}>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <label className="relative w-full max-w-sm">
              <span className="sr-only">{t('admin.sh.find')}</span>
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('admin.sh.find')}
                className="h-10 w-full rounded-control border bg-card ps-9 pe-3 text-sm placeholder:text-muted-foreground"
              />
            </label>
            {query.trim() !== '' && <span className="text-sm text-muted-foreground" aria-live="polite">{t('admin.sh.found', { n: formatNumber(matches.size, lang) })}</span>}
          </div>

          <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
            {d.shards.map((s) => (
              <Vault key={s.shardId} shard={s} stores={d.stores.filter((x) => x.shardId === s.shardId)} query={query.trim()} matches={matches} />
            ))}
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
            <Recent stores={d.stores} names={names} />
            <section className="rounded-store border bg-card p-5 text-sm sm:p-6">
              <ul className="flex flex-col gap-2.5">
                <li className="flex items-center gap-2.5"><span className="flex gap-0.5" aria-hidden="true">{['#2C518F', '#923B35', '#34604A'].map((c) => <span key={c} className="size-3.5 rounded-[4px]" style={{ background: c }} />)}</span>{t('admin.sh.legendActive')}</li>
                <li className="flex items-center gap-2.5"><span className="size-3.5 rounded-[4px] bg-accent ring-2 ring-accent ring-offset-1 ring-offset-card" aria-hidden="true" />{t('admin.sh.legendMoving')}</li>
                <li className="flex items-center gap-2.5"><span className="size-3.5 rounded-[4px] bg-muted-foreground ring-2 ring-foreground ring-offset-1 ring-offset-card" aria-hidden="true" />{t('admin.sh.legendMatch')}</li>
              </ul>
              <p className="mt-4 text-xs text-muted-foreground">{t('admin.sh.note')}</p>
            </section>
          </div>
        </div>
      )}
    </MerchantPage>
  );
}
