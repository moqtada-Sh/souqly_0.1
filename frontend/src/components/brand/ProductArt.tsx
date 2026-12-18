// Deterministic product visual (the catalogue has no images): category gradient + one of 6 patterns chosen by
// hash(id) + the category icon. Pure: the same props always render the same SVG.
import { memo } from 'react';
import { hash } from '@/lib/hash';
import { cn } from '@/lib/utils';
import { categoryStyle } from './categories';

export const PATTERNS = ['dots', 'waves', 'grid', 'stars', 'rings', 'diagonal'] as const;
export type PatternName = (typeof PATTERNS)[number];
export const patternFor = (id: number | string): PatternName => PATTERNS[hash(id) % PATTERNS.length]!;

function PatternLayer({ kind, pid }: { kind: PatternName; pid: string }) {
  const stroke = { fill: 'none', stroke: 'white', strokeOpacity: 0.22, strokeWidth: 1.2 } as const;
  const body: Record<PatternName, JSX.Element> = {
    dots: <circle cx="6" cy="6" r="1.6" fill="white" fillOpacity="0.26" />,
    waves: <path d="M0 8 q4 -5 8 0 t8 0" {...stroke} />,
    grid: <path d="M12 0V12H0" {...stroke} />,
    stars: <path d="M6 1.5l1.3 3.2 3.2 1.3-3.2 1.3L6 10.5 4.7 7.3 1.5 6l3.2-1.3z" fill="white" fillOpacity="0.2" />,
    rings: <circle cx="8" cy="8" r="5" {...stroke} />,
    diagonal: <path d="M-2 2l4-4M0 12L12 0M10 14l4-4" {...stroke} />,
  };
  const size = kind === 'waves' || kind === 'rings' ? 16 : 12;
  return (
    <>
      <defs>
        <pattern id={pid} width={size} height={size} patternUnits="userSpaceOnUse">
          {body[kind]}
        </pattern>
      </defs>
      <rect width="100" height="100" fill={`url(#${pid})`} />
    </>
  );
}

export interface ProductArtProps {
  id: number;
  category: string;
  title: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

export const ProductArt = memo(function ProductArt({ id, category, title, size = 'md', className }: ProductArtProps) {
  const { hue, icon: Icon } = categoryStyle(category);
  const kind = patternFor(id);
  const shift = (hash(`${id}:${category}`) % 24) - 12; // a little variety inside the category hue
  const h1 = (hue + shift + 360) % 360;
  const h2 = (hue + shift + 28) % 360;
  const gid = `pa-g-${id}`;
  const pid = `pa-p-${id}`;
  const icon = { xs: 'size-4', sm: 'size-6', md: 'size-12', lg: 'size-24' }[size];
  return (
    <div
      role="img"
      aria-label={title}
      className={cn('relative isolate overflow-hidden', size === 'xs' || size === 'sm' ? 'rounded-[8px]' : 'rounded-card', className)}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={`hsl(${h1} 62% 52%)`} />
            <stop offset="1" stopColor={`hsl(${h2} 58% 34%)`} />
          </linearGradient>
        </defs>
        <rect width="100" height="100" fill={`url(#${gid})`} />
        <PatternLayer kind={kind} pid={pid} />
        <circle cx="50" cy="50" r="27" fill="white" fillOpacity="0.12" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-white">
        <Icon className={cn(icon, 'drop-shadow-sm')} strokeWidth={size === 'lg' ? 1.25 : 1.6} aria-hidden="true" />
      </div>
    </div>
  );
});
