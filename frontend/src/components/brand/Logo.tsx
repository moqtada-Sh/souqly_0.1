// Souqly brand: the mark is an 8-point star (khatam, two squares at 45°) cut into a rounded tile, with a small
// arch (a souq doorway) at its heart. The wordmark follows the UI language: "Souqly" / "سوقلي".
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn('size-8 shrink-0', className)} role="img" aria-label={title ?? 'Souqly'}>
      <defs>
        <linearGradient id="sq-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="hsl(168 76% 34%)" />
          <stop offset="1" stopColor="hsl(176 70% 22%)" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#sq-tile)" />
      <g transform="translate(20 20)" fill="none" stroke="hsl(38 92% 56%)" strokeWidth="2.2" strokeLinejoin="round">
        <rect x="-10" y="-10" width="20" height="20" rx="1.5" />
        <rect x="-10" y="-10" width="20" height="20" rx="1.5" transform="rotate(45)" />
      </g>
      <path d="M16.2 25.5v-4.3a3.8 3.8 0 0 1 7.6 0v4.3z" fill="hsl(36 33% 98%)" />
    </svg>
  );
}

/** compact: mark only. responsive: mark only below the sm breakpoint (narrow phone headers). */
export function Logo({ className, compact = false, responsive = false }: { className?: string; compact?: boolean; responsive?: boolean }) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark title={t('brand.name')} />
      {!compact && (
        <span
          className={cn(
            'text-xl leading-none font-bold text-foreground',
            !ar && 'tracking-heading',
            responsive && 'hidden sm:inline',
          )}
          aria-hidden="true"
        >
          {ar ? (
            'سوقلي'
          ) : (
            <>
              Souq<span className="text-primary">ly</span>
            </>
          )}
        </span>
      )}
    </span>
  );
}
