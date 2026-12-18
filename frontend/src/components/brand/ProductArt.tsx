// Deterministic product visual (the catalogue has no images): a muted, dark category-hue gradient (40–42 % saturation), one of six patterns drawn
// from tatreez embroidery and Hebron glass (chosen by hash(id)), and the category icon. Pure: same props → same SVG.
import { memo } from 'react';
import { hash } from '@/lib/hash';
import { cn } from '@/lib/utils';
import { categoryStyle } from './categories';

export const PATTERNS = ['dots', 'grid', 'diagonal', 'rings', 'cross-stitch', 'waves'] as const;
export type PatternName = (typeof PATTERNS)[number];
export const patternFor = (id: number | string): PatternName => PATTERNS[hash(id) % PATTERNS.length]!;

// Each tile is drawn in white; the layer sits at 22 % opacity over the gradient.
function tile(kind: PatternName): { size: number; body: JSX.Element } {
  const s = { fill: 'none', stroke: 'white', strokeWidth: 1.4, strokeLinecap: 'round' } as const;
  switch (kind) {
    case 'dots': // glass beads
      return { size: 10, body: <circle cx="5" cy="5" r="1.7" fill="white" /> };
    case 'grid': // the embroidery canvas
      return { size: 10, body: <path d="M10 0V10H0" {...s} /> };
    case 'diagonal': // couching lines
      return { size: 10, body: <path d="M-1 1l2-2M0 10L10 0M9 11l2-2" {...s} /> };
    case 'rings': // blown-glass bubbles
      return { size: 16, body: <circle cx="8" cy="8" r="5" {...s} /> };
    case 'cross-stitch': // tatreez: a small x on a grid, with an 8-point star every other cell
      return {
        size: 14,
        body: (
          <>
            <path d="M3 3l4 4M7 3l-4 4" {...s} />
            <path d="M10.5 8.5l2 2M12.5 8.5l-2 2" {...s} strokeWidth={1.1} />
          </>
        ),
      };
    case 'waves': // glass ripple
      return { size: 16, body: <path d="M0 8q4-5 8 0t8 0" {...s} /> };
  }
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
  const shift = (hash(`${id}:${category}`) % 20) - 10; // a little variety inside the category hue
  const h1 = (hue + shift + 360) % 360;
  const h2 = (hue + shift + 24) % 360;
  const gid = `pa-g-${id}`;
  const pid = `pa-p-${id}`;
  const t = tile(kind);
  const icon = { xs: 'size-4', sm: 'size-5', md: 'size-12', lg: 'size-24' }[size];
  const small = size === 'xs' || size === 'sm';
  return (
    <div role="img" aria-label={title} className={cn('relative isolate overflow-hidden', small ? 'rounded-[7px]' : 'rounded-card', className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0.6" y2="1">
            <stop offset="0" stopColor={`hsl(${h1} 40% 42%)`} />
            <stop offset="1" stopColor={`hsl(${h2} 42% 25%)`} />
          </linearGradient>
          <pattern id={pid} width={t.size} height={t.size} patternUnits="userSpaceOnUse">
            {t.body}
          </pattern>
        </defs>
        <rect width="100" height="100" fill={`url(#${gid})`} />
        <rect width="100" height="100" fill={`url(#${pid})`} opacity="0.22" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-white">
        <Icon className={cn(icon, 'transition-transform duration-200 ease-out group-hover:scale-110')} strokeWidth={size === 'lg' ? 1.2 : 1.5} aria-hidden="true" />
      </div>
    </div>
  );
});
