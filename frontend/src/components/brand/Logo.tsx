// Souqly brand: a souq doorway arch in Hebron-glass blue with an 8-point star (khatam) in saffron at its heart.
// The wordmark follows the UI language ("Souqly" / "سوقلي"), set in Plex Sans Condensed / Plex Arabic.
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 40 44" className={cn('h-9 w-auto shrink-0', className)} role="img" aria-label={title ?? 'Souqly'}>
      {/* the arch: a doorway with a rounded top */}
      <path d="M4 44V20C4 10.06 11.16 2 20 2s16 8.06 16 18v24z" fill="hsl(218 70% 38%)" />
      <path d="M9 44V21c0-6.9 4.92-12.5 11-12.5S31 14.1 31 21v23z" fill="hsl(218 72% 30%)" />
      {/* the khatam: two squares at 45° */}
      <g transform="translate(20 25)" fill="hsl(40 82% 50%)">
        <rect x="-6.2" y="-6.2" width="12.4" height="12.4" rx="1" />
        <rect x="-6.2" y="-6.2" width="12.4" height="12.4" rx="1" transform="rotate(45)" />
        <circle r="2.6" fill="hsl(218 72% 30%)" />
      </g>
    </svg>
  );
}

/** compact: mark only. responsive: mark only below the sm breakpoint (narrow phone headers). */
export function Logo({ className, compact = false, responsive = false, tone = 'default' }: { className?: string; compact?: boolean; responsive?: boolean; tone?: 'default' | 'inverse' }) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  return (
    <span className={cn('inline-flex items-end gap-2', className)}>
      <LogoMark title={t('brand.name')} />
      {!compact && (
        <span
          className={cn(
            'font-display pb-0.5 text-[26px] leading-none font-bold',
            tone === 'inverse' ? 'text-white' : 'text-foreground',
            !ar && 'tracking-heading',
            responsive && 'hidden sm:inline',
          )}
          aria-hidden="true"
        >
          {ar ? 'سوقلي' : 'Souqly'}
        </span>
      )}
    </span>
  );
}
