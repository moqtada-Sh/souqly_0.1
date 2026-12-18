// One door of the souq arcade: a tall arch (rounded top, 84px), a striped awning in the store colour clipped by
// the arch, the store mark, three of its newest products, then the store's name and currency on the threshold.
import { useQueryClient } from '@tanstack/react-query';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { prefetchStore } from '@/api/catalog';
import type { StoreCard } from '@/api/types';
import { awningStyle } from '@/components/brand/Awning';
import { ProductArt } from '@/components/brand/ProductArt';
import { StoreMark } from '@/components/brand/StoreMark';
import { storeColor } from '@/components/brand/storeColor';

/** A scalloped valance under the awning stripes: half-discs in the store colour. */
export function valanceStyle(color: string): CSSProperties {
  return { backgroundImage: `radial-gradient(circle at 50% 0, ${color} 6.5px, transparent 7px)`, backgroundSize: '14px 8px', backgroundRepeat: 'repeat-x' };
}

export function StoreDoor({ store, inert = false }: { store: StoreCard; inert?: boolean }) {
  const color = storeColor(store.slug);
  const qc = useQueryClient();
  return (
    <Link
      to={`/s/${store.slug}`}
      tabIndex={inert ? -1 : undefined}
      onPointerEnter={() => prefetchStore(qc, store)}
      onFocus={() => prefetchStore(qc, store)}
      className="group flex w-[184px] shrink-0 flex-col items-center rounded-t-door outline-none sm:w-[200px]"
      style={{ '--store': color } as CSSProperties}
    >
      <span className="relative flex h-[236px] w-full flex-col items-center overflow-hidden rounded-t-door border border-b-0 bg-card transition-colors duration-200 group-hover:border-(--store) group-focus-visible:border-(--store) group-focus-visible:ring-4 group-focus-visible:ring-ring/30 sm:h-[256px]">
        <span aria-hidden="true" className="h-[72px] w-full shrink-0" style={awningStyle(color)} />
        <span aria-hidden="true" className="h-2 w-full shrink-0" style={valanceStyle(color)} />
        <StoreMark name={store.name} slug={store.slug} size="lg" className="mt-5 transition-transform duration-200 group-hover:scale-105" />
        <span className="mt-auto grid w-full grid-cols-3 gap-1.5 px-3.5 pb-3.5">
          {store.preview.slice(0, 3).map((p) => (
            <ProductArt key={p.id} id={p.id} category={p.category} title={p.title} size="xs" className="aspect-square w-full" />
          ))}
        </span>
      </span>
      {/* the stone threshold */}
      <span aria-hidden="true" className="h-1.5 w-[calc(100%+16px)] rounded-full bg-border" />
      <span className="mt-3 w-full truncate px-1 text-center font-display text-lg font-semibold leading-tight" dir="auto">
        {store.name}
      </span>
      <span className="num text-xs font-medium text-muted-foreground" dir="ltr">{store.currency}</span>
    </Link>
  );
}

export function StoreDoorSkeleton() {
  return (
    <span className="flex w-[184px] shrink-0 flex-col items-center sm:w-[200px]" aria-hidden="true">
      <span className="h-[236px] w-full animate-pulse rounded-t-door bg-muted sm:h-[256px]" />
      <span className="h-1.5 w-[calc(100%+16px)] rounded-full bg-border" />
      <span className="mt-3 h-5 w-28 rounded-[6px] bg-muted" />
      <span className="mt-1.5 h-3 w-10 rounded-[6px] bg-muted" />
    </span>
  );
}
