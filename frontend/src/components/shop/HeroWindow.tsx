// The home page's one show piece: a Hebron-glass window. An arched ink frame (the lead) holds six panes of coloured
// glass, each a category photo seen through one of the souq's colours. It moves only when the visitor does: it leans a
// little toward the pointer, a pane clears to its true colours and names its category under the pointer or keyboard
// focus, and a pane opens that category in the biggest store. Wide screens only (hidden, and not downloaded, on
// phones); reduced motion keeps everything still.
import { useRef, type CSSProperties, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { categoryPhoto } from '@/components/brand/categoryPhotos';
import { cn } from '@/lib/utils';

// category → the glass it is seen through (Hebron glass blue, saffron, tatreez red, olive, teal glaze, plum)
const PANES: [string, string][] = [
  ['Home', '#1D4FA3'],
  ['Jewelry', '#E8A317'],
  ['Apparel', '#B4322A'],
  ['Garden', '#34604A'],
  ['Grocery', '#195A61'],
  ['Books', '#5A447F'],
];

export function HeroWindow({ storeSlug }: { storeSlug?: string }) {
  const { t } = useTranslation();
  const frame = useRef<HTMLDivElement>(null);
  const still = () => typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const lean = (e: PointerEvent<HTMLDivElement>) => {
    const el = frame.current;
    if (!el || still() || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', `${(x * 7).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
  };
  const rest = () => {
    const el = frame.current;
    if (!el) return;
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--rx', '0deg');
  };

  return (
    <div className="hidden lg:block [perspective:1400px]" onPointerMove={lean} onPointerLeave={rest}>
      <div
        ref={frame}
        className="hero-window relative mx-auto aspect-[4/5] w-full max-w-[460px] rounded-t-full rounded-b-[14px] bg-sidebar p-2.5 shadow-lifted ring-1 ring-border"
        style={{ '--rx': '0deg', '--ry': '0deg', '--gx': '50%', '--gy': '30%' } as CSSProperties}
      >
        {/* keystone: the saffron 8-point star at the top of the arch */}
        <svg viewBox="-12 -12 24 24" className="absolute inset-x-0 -top-5 z-10 mx-auto size-10 rounded-full bg-sidebar p-1.5 ring-4 ring-background" aria-hidden="true">
          <rect x="-6.2" y="-6.2" width="12.4" height="12.4" rx="1" fill="#E8A317" />
          <rect x="-6.2" y="-6.2" width="12.4" height="12.4" rx="1" fill="#E8A317" transform="rotate(45)" />
          <circle r="2.6" fill="#163E85" />
        </svg>
        <ul className="grid size-full grid-cols-2 grid-rows-[1.35fr_1fr_1fr] gap-2.5 overflow-hidden rounded-t-full rounded-b-[8px]">
          {PANES.map(([cat, glass], i) => {
            const label = t(`categories.${cat}`, { defaultValue: cat });
            return (
              <li key={cat} className="relative">
                <Link
                  to={storeSlug ? `/s/${storeSlug}?category=${encodeURIComponent(cat)}` : '/search'}
                  className="pane group absolute inset-0 overflow-hidden rounded-[4px] outline-none focus-visible:ring-4 focus-visible:ring-accent"
                  aria-label={t('home.windowPane', { category: label })}
                  style={{ '--glass': glass } as CSSProperties}
                >
                  <img
                    src={categoryPhoto(cat)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    width={560}
                    height={560}
                    className={cn('size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06] group-focus-visible:scale-[1.06]', i < 2 && 'object-[50%_70%]')}
                  />
                  {/* the coloured glass: clears under the pointer or keyboard focus */}
                  <span className="absolute inset-0 bg-[var(--glass)] opacity-60 mix-blend-multiply transition-opacity duration-300 group-hover:opacity-0 group-focus-visible:opacity-0" aria-hidden="true" />
                  <span className="pane-glare absolute inset-0" aria-hidden="true" />
                  <span className="absolute inset-x-2 bottom-2 translate-y-2 rounded-full bg-background/92 px-3 py-1 text-center text-sm font-semibold text-foreground opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
                    {label}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
