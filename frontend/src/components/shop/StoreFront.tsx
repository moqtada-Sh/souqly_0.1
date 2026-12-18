// Store card in the shop-front style: a thin striped awning in the store colour, the mark, name, "N products · CUR"
// and three of its newest products. Hover only changes the border to the store colour: no lift, no shadow.
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { StoreCard } from '@/api/types';
import { Awning } from '@/components/brand/Awning';
import { ProductArt } from '@/components/brand/ProductArt';
import { StoreMark } from '@/components/brand/StoreMark';
import { storeColor } from '@/components/brand/storeColor';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocale } from '@/hooks/useStores';
import { formatNumber } from '@/lib/format';

export function StoreFront({ store, onIntent }: { store: StoreCard; onIntent?: () => void }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const color = storeColor(store.slug);
  return (
    <Link
      to={`/s/${store.slug}`}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className="group flex flex-col overflow-hidden rounded-store border bg-card transition-colors duration-200 hover:border-(--store) focus-visible:border-(--store)"
      style={{ '--store': color } as CSSProperties}
    >
      <Awning color={color} />
      <div className="flex items-center gap-3 px-4 pt-4">
        <StoreMark name={store.name} slug={store.slug} />
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold leading-tight"><bdi dir="auto" className="bidi-trunc">{store.name}</bdi></h3>
          <p className="text-sm text-muted-foreground">
            {t('home.storeMeta', { count: store.products, n: formatNumber(store.products, lang) })} ·{' '}
            <span className="num" dir="ltr">{store.currency}</span>
          </p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 p-4">
        {store.preview.slice(0, 3).map((p) => (
          <ProductArt key={p.id} id={p.id} category={p.category} title={p.title} size="sm" className="aspect-square w-full" />
        ))}
      </div>
    </Link>
  );
}

export function StoreFrontSkeleton() {
  return (
    <div className="flex flex-col overflow-hidden rounded-store border bg-card" aria-hidden="true">
      <div className="h-2.5 bg-muted" />
      <div className="flex items-center gap-3 px-4 pt-4">
        <Skeleton className="size-11 rounded-[12px]" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 p-4">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="aspect-square w-full rounded-[7px]" />)}
      </div>
    </div>
  );
}
