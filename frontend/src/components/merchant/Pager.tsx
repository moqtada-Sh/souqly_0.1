import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DirIcon } from '@/components/layout/DirIcon';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/hooks/useStores';
import { formatNumber } from '@/lib/format';

export function Pager({ page, hasPrev, hasNext, prev, next, busy }: { page: number; hasPrev: boolean; hasNext: boolean; prev: () => void; next: () => void; busy?: boolean }) {
  const { t } = useTranslation();
  const lang = useLocale();
  if (!hasPrev && !hasNext) return null;
  return (
    <nav className="mt-4 flex items-center justify-end gap-2" aria-label={t('merchant.pages')}>
      <span className="me-2 text-sm text-muted-foreground">{t('merchant.page', { n: formatNumber(page, lang) })}</span>
      <Button variant="outline" size="sm" disabled={!hasPrev || busy} onClick={prev}>
        <DirIcon icon={ChevronLeft} className="size-4" />
        {t('merchant.prev')}
      </Button>
      <Button variant="outline" size="sm" disabled={!hasNext || busy} onClick={next}>
        {t('merchant.next')}
        <DirIcon icon={ChevronRight} className="size-4" />
      </Button>
    </nav>
  );
}

/** "34 ms": the server time of one block or request, from the API (subtle, for the video). */
export function MsBadge({ ms, className = '' }: { ms: number | undefined; className?: string }) {
  const lang = useLocale();
  if (ms === undefined) return null;
  return (
    <span className={`num inline-flex h-5 items-center rounded-full bg-muted px-2 font-mono text-[11px] text-muted-foreground ${className}`} dir="ltr" title="server time">
      {formatNumber(Math.round(ms * 10) / 10, lang)} ms
    </span>
  );
}
