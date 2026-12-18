// The 8-point star tiling, as an inline SVG pattern at low opacity. Used sparingly: hero, empty states, auth.
import { useId } from 'react';
import { cn } from '@/lib/utils';

export function StarPattern({ className, size = 56 }: { className?: string; size?: number }) {
  const id = useId().replace(/:/g, '');
  const s = size;
  const h = s / 2;
  const r = s * 0.3;
  const star = (cx: number, cy: number) =>
    `M${cx - r},${cy - r}h${2 * r}v${2 * r}h${-2 * r}z M${cx},${cy - r * 1.414}l${r * 1.414},${r * 1.414}l${-r * 1.414},${r * 1.414}l${-r * 1.414},${-r * 1.414}z`;
  return (
    <svg aria-hidden="true" className={cn('pointer-events-none absolute inset-0 size-full', className)}>
      <defs>
        <pattern id={id} width={s} height={s} patternUnits="userSpaceOnUse">
          <path d={star(h, h)} fill="none" stroke="currentColor" strokeWidth="1" />
          <circle cx={0} cy={0} r={2} fill="currentColor" />
          <circle cx={s} cy={0} r={2} fill="currentColor" />
          <circle cx={0} cy={s} r={2} fill="currentColor" />
          <circle cx={s} cy={s} r={2} fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} style={{ opacity: 'var(--pattern-opacity)' }} />
    </svg>
  );
}
