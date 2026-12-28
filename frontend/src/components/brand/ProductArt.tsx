// Deterministic product visual (the catalogue has no images): a muted, dark category-hue gradient (40–42 % saturation), one of six patterns drawn
// from tatreez embroidery and Hebron glass (chosen by hash(id)), and the category icon. Pure: same props → same SVG.
import { memo, useState } from 'react';
import { hash } from '@/lib/hash';
import { cn } from '@/lib/utils';
import { categoryStyle } from './categories';
import { categoryPhoto } from './categoryPhotos';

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

/** Gradient stops (saturation lightness). The white icon sits on them: the lighter stop keeps ≥ 3:1 with white for
 *  every hue (WCAG 1.4.11, non-text), checked in brand.test.tsx. */
export const ART_LIGHT = '40% 42%';
export const ART_DARK = '42% 25%';
/** Max hue offset from the category hue, so products of one category differ but stay in its colour family. */
export const HUE_SPREAD = 14;

/** Gradient hues for a product: its category hue moved by hash(id) within ±HUE_SPREAD°, then +24° for the dark end. */
export function artHues(id: number | string, categoryHue: number): [number, number] {
  const shift = (hash(`hue:${id}`) % (2 * HUE_SPREAD + 1)) - HUE_SPREAD;
  const h1 = (categoryHue + shift + 360) % 360;
  return [h1, (h1 + 24) % 360];
}

export interface ProductArtProps {
  id: number;
  category: string;
  title: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

/** Per-product framing of the category photo: zoom 1.0–1.35 around a hashed focal point, mirrored for half the
 *  products, so neighbours of one category differ. */
export function photoFrame(id: number | string): { scale: number; x: number; y: number; flip: boolean } {
  const h = hash(`photo:${id}`);
  const scale = 1 + (h % 36) / 100;
  const flip = ((h >>> 18) & 1) === 1;
  let x = 20 + ((h >>> 6) % 61);
  // A mirrored zoom of s around x% covers the tile only while 100/(1+s) <= x <= 100s/(1+s); outside that the photo
  // slides off one side and leaves a strip bare. (>>> keeps the shifted hash unsigned, so x and y stay in 20-80.)
  if (flip) x = Math.min(Math.max(x, 100 / (1 + scale)), (100 * scale) / (1 + scale));
  return { scale, x, y: 20 + ((h >>> 12) % 61), flip };
}

export const ProductArt = memo(function ProductArt({ id, category, title, size = 'md', className }: ProductArtProps) {
  const { hue, icon: Icon } = categoryStyle(category);
  const photo = categoryPhoto(category);
  const [shown, setShown] = useState<'loading' | 'ok' | 'failed'>('loading');
  const kind = patternFor(id);
  const [h1, h2] = artHues(id, hue);
  const gid = `pa-g-${id}`;
  const pid = `pa-p-${id}`;
  const t = tile(kind);
  const frame = photoFrame(id);
  const icon = { xs: 'size-4', sm: 'size-5', md: 'size-12', lg: 'size-24' }[size];
  const small = size === 'xs' || size === 'sm';
  return (
    <div role="img" aria-label={title} className={cn('relative isolate overflow-hidden', small ? 'rounded-[7px]' : 'rounded-card', className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0.6" y2="1">
            <stop offset="0" stopColor={`hsl(${h1} ${ART_LIGHT})`} />
            <stop offset="1" stopColor={`hsl(${h2} ${ART_DARK})`} />
          </linearGradient>
          <pattern id={pid} width={t.size} height={t.size} patternUnits="userSpaceOnUse">
            {t.body}
          </pattern>
        </defs>
        <rect width="100" height="100" fill={`url(#${gid})`} />
        <rect width="100" height="100" fill={`url(#${pid})`} opacity="0.22" />
      </svg>
      <div className={cn('absolute inset-0 grid place-items-center text-white', shown === 'ok' && 'invisible')}>
        <Icon className={cn(icon, 'transition-transform duration-200 ease-out group-hover:scale-110')} strokeWidth={size === 'lg' ? 1.2 : 1.5} aria-hidden="true" />
      </div>
      {photo && shown !== 'failed' && (
        <>
          <img
            src={photo}
            alt=""
            loading="lazy"
            decoding="async"
            width={560}
            height={560}
            onLoad={() => setShown('ok')}
            onError={() => setShown('failed')}
            className={cn(
              'absolute inset-0 size-full object-cover transition-opacity duration-300 ease-out',
              shown === 'ok' ? 'opacity-100' : 'opacity-0',
            )}
            style={{ transformOrigin: `${frame.x}% ${frame.y}%`, scale: frame.flip ? `-${frame.scale} ${frame.scale}` : String(frame.scale) }}
          />
          {/* glass over the photo: the product's hue, deepening to the bottom edge, and the tatreez pattern faintly */}
          <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className={cn('absolute inset-0 size-full transition-opacity duration-300', shown === 'ok' ? 'opacity-100' : 'opacity-0')} aria-hidden="true">
            <defs>
              <linearGradient id={`${gid}-v`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0.45" stopColor={`hsl(${h2} ${ART_DARK})`} stopOpacity="0" />
                <stop offset="1" stopColor={`hsl(${h2} ${ART_DARK})`} stopOpacity="0.55" />
              </linearGradient>
            </defs>
            <rect width="100" height="100" fill={`hsl(${h1} ${ART_LIGHT})`} opacity="0.16" style={{ mixBlendMode: 'multiply' }} />
            <rect width="100" height="100" fill={`url(#${gid}-v)`} />
            {size !== 'lg' && <rect width="100" height="100" fill={`url(#${pid})`} opacity="0.07" />}
          </svg>
        </>
      )}
    </div>
  );
});
