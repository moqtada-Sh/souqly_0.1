// Admin tenants: every tenant with its plan and store count (one statement, ~180 rows). Filtering by name and plan
// happens in the browser: the list is small and already loaded.
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { adminKeys, tenants as listTenants } from '@/api/admin';
import { PLAN_TONE, PlanBadge } from '@/components/admin/PlanBadge';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useLastTiming } from '@/hooks/useLastTiming';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

export function Component() {
  const { t } = useTranslation();
  const lang = useLocale();
  useTitle(t('admin.tenants'));
  const ms = useLastTiming('/admin/tenants');
  const q = useQuery({ queryKey: adminKeys.tenants, queryFn: ({ signal }) => listTenants(signal), staleTime: 60_000 });
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<string | null>(null);
  const all = q.data?.tenants ?? [];
  const plans = [...new Set(all.map((x) => x.plan))].sort((a, b) => (PLAN_TONE[b as keyof typeof PLAN_TONE] ? 1 : 0) - (PLAN_TONE[a as keyof typeof PLAN_TONE] ? 1 : 0) || a.localeCompare(b));
  const count = (p: string) => all.filter((x) => x.plan === p).length;
  const needle = text.trim().toLowerCase();
  const rows = all.filter((x) => (!plan || x.plan === plan) && (!needle || x.name.toLowerCase().includes(needle) || String(x.id) === needle));
  const stores = all.reduce((s, x) => s + Number(x.stores), 0);

  return (
    <MerchantPage
      title={t('admin.tenants')}
      lede={q.isSuccess ? t('admin.ten.lede', { n: formatNumber(all.length, lang), stores: formatNumber(stores, lang) }) : undefined}
      ms={q.isSuccess ? ms : undefined}
    >
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">{t('admin.ten.search')}</span>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('admin.ten.search')} className="h-10 ps-9" type="search" />
        </label>
        <div className="flex gap-1 rounded-control bg-muted p-1" role="radiogroup" aria-label={t('admin.ten.plan')}>
          {[null, ...plans].map((p) => (
            <button
              key={p ?? 'all'}
              type="button"
              role="radio"
              aria-checked={plan === p}
              onClick={() => setPlan(p)}
              className={cn('rounded-[8px] px-3 py-1.5 text-sm font-medium transition-colors', plan === p ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground')}
            >
              {p ? t(`admin.plan.${p}`, { defaultValue: p }) : t('admin.ten.all')}
              <span className="num ms-1.5 text-xs text-muted-foreground">{formatNumber(p ? count(p) : all.length, lang)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5">
        {q.isError ? (
          <ErrorView kind={kindOf(q.error)} onRetry={() => void q.refetch()} />
        ) : (
          <div className="overflow-x-auto rounded-store border bg-card">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="w-20 px-4 py-3 text-start font-medium">#</th>
                  <th className="px-4 py-3 text-start font-medium">{t('admin.ten.name')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('admin.ten.plan')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t('admin.ten.stores')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.isPending
                  ? Array.from({ length: 10 }, (_, i) => <tr key={i}><td colSpan={4} className="px-4 py-3"><Skeleton className="h-5 w-full" /></td></tr>)
                  : rows.map((x) => (
                      <tr key={x.id} data-tenant={x.id}>
                        <td className="num px-4 py-2.5 text-muted-foreground">{formatNumber(x.id, lang, { useGrouping: false })}</td>
                        <td className="px-4 py-2.5 font-medium"><bdi dir="auto" className="bidi-trunc max-w-96">{x.name}</bdi></td>
                        <td className="px-4 py-2.5"><PlanBadge plan={x.plan} /></td>
                        <td className="num px-4 py-2.5 text-end">{formatNumber(Number(x.stores), lang)}</td>
                      </tr>
                    ))}
                {q.isSuccess && rows.length === 0 && (
                  <tr><td colSpan={4} className="px-4 py-10 text-center text-muted-foreground">{t('admin.ten.none')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </MerchantPage>
  );
}
