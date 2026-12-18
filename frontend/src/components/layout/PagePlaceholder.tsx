// F0 placeholder for pages whose data arrives in a later phase: the real page header plus content-shaped skeletons.
import { useTranslation } from 'react-i18next';
import { StarPattern } from '@/components/brand/Pattern';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export function PagePlaceholder({ titleKey, layout = 'grid', wide = true }: { titleKey: string; layout?: 'grid' | 'table' | 'dashboard' | 'form'; wide?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cn('mx-auto w-full px-4 py-8 sm:px-6', wide ? 'max-w-7xl' : 'max-w-md')}>
      <header className="relative isolate overflow-hidden rounded-card border bg-card p-6 shadow-soft sm:p-8">
        <div className="absolute inset-0 -z-10 text-primary"><StarPattern /></div>
        <h1 className="text-2xl font-bold tracking-heading sm:text-3xl">{t(titleKey)}</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">{t('page.comingNext')} — {t('page.comingNextBody')}</p>
      </header>
      {layout === 'grid' && (
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex flex-col gap-3">
              <Skeleton className="aspect-square w-full rounded-card" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          ))}
        </div>
      )}
      {layout === 'dashboard' && (
        <>
          <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 w-full rounded-card" />)}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-72 w-full rounded-card lg:col-span-2" />
            <Skeleton className="h-72 w-full rounded-card" />
          </div>
        </>
      )}
      {layout === 'table' && (
        <div className="mt-8 overflow-hidden rounded-card border bg-card">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-b px-5 py-4 last:border-b-0">
              <Skeleton className="size-9 rounded-[8px]" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
          ))}
        </div>
      )}
      {layout === 'form' && (
        <div className="mt-8 flex flex-col gap-4 rounded-card border bg-card p-6">
          {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          <Skeleton className="mt-2 h-11 w-full" />
        </div>
      )}
    </div>
  );
}
