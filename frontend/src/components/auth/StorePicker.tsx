// Store picker for login and register: every store is loaded once (all cursor pages, cached for 30 minutes) and
// filtered on the client by name or slug. A list of StoreMark rows; arrow keys move, Enter picks.
import { useQuery } from '@tanstack/react-query';
import { Check, Search } from 'lucide-react';
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { listStores } from '@/api/catalog';
import type { StoreCard, StoreSummary } from '@/api/types';
import { StoreMark } from '@/components/brand/StoreMark';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

export const allStoresKey = ['catalog', 'stores', 'all'] as const;

export async function fetchAllStores(signal?: AbortSignal): Promise<StoreCard[]> {
  const out: StoreCard[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 50; i++) {
    const page = await listStores(cursor, signal);
    out.push(...page.stores);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return out;
}

export function useAllStores() {
  return useQuery({ queryKey: allStoresKey, queryFn: ({ signal }) => fetchAllStores(signal), staleTime: 30 * 60_000, gcTime: 60 * 60_000 });
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export function StorePicker({ value, onChange }: { value: StoreSummary | null; onChange: (s: StoreSummary) => void }) {
  const { t } = useTranslation();
  const q = useAllStores();
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const shown = useMemo(() => {
    const n = norm(term.trim());
    const all = q.data ?? [];
    return (n ? all.filter((s) => norm(s.name).includes(n) || s.slug.includes(n)) : all).slice(0, 60);
  }, [q.data, term]);

  const move = (d: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, active + d));
    setActive(next);
    listRef.current?.querySelector<HTMLElement>(`[data-i="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') (e.preventDefault(), move(1));
    else if (e.key === 'ArrowUp') (e.preventDefault(), move(-1));
    else if (e.key === 'Enter' && shown[active]) (e.preventDefault(), onChange(shown[active]!));
  };

  if (q.isError) return <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <div className="overflow-hidden rounded-store border bg-card">
      <div className="flex items-center gap-2.5 border-b px-3.5">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
          placeholder={t('auth.findStore')}
          aria-label={t('auth.findStore')}
          aria-controls={listId}
          aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
          role="combobox"
          aria-expanded="true"
          autoComplete="off"
          className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
        {q.data && <span className="num text-xs text-muted-foreground">{shown.length < q.data.length ? `${shown.length}/${q.data.length}` : q.data.length}</span>}
      </div>
      <ul ref={listRef} id={listId} role="listbox" aria-label={t('auth.store')} className="max-h-72 overflow-y-auto p-1.5">
        {q.isPending
          ? Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 px-2.5 py-2"><Skeleton className="size-8 rounded-[9px]" /><Skeleton className="h-4 w-48" /></li>
            ))
          : shown.map((s, i) => {
              const picked = value?.id === s.id;
              return (
                <li
                  key={s.id}
                  id={`${listId}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={picked}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => onChange(s)}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-control px-2.5 py-2', i === active && 'bg-muted', picked && 'bg-primary/10')}
                >
                  <StoreMark name={s.name} slug={s.slug} size="sm" />
                  <span className="min-w-0 flex-1 text-[15px] font-medium"><bdi dir="auto" className="bidi-trunc">{s.name}</bdi></span>
                  <span className="num text-xs text-muted-foreground" dir="ltr">{s.currency}</span>
                  {picked && <Check className="size-4 text-primary" aria-hidden="true" />}
                </li>
              );
            })}
        {q.isSuccess && shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t('auth.noStore')}</li>}
      </ul>
    </div>
  );
}

/** The chosen store as one line with a "Change" button. */
export function PickedStore({ store, onChange }: { store: StoreSummary; onChange: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 rounded-store border bg-card p-3">
      <StoreMark name={store.name} slug={store.slug} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted-foreground">{t('auth.store')}</span>
        <span className="block font-semibold"><bdi dir="auto" className="bidi-trunc">{store.name}</bdi></span>
      </span>
      <button type="button" onClick={onChange} className="rounded-[8px] px-2.5 py-1.5 text-sm font-medium text-primary hover:bg-muted">
        {t('auth.change')}
      </button>
    </div>
  );
}
