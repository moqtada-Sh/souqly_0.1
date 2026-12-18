// Account: a profile card from /auth/me (email, role, store only), then "recently viewed", loaded after the page.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { meKeys, recentlyViewed } from '@/api/me';
import { ProductArt } from '@/components/brand/ProductArt';
import { StoreMark } from '@/components/brand/StoreMark';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/hooks/useCart';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { formatRelative } from '@/lib/format';

function Recent({ slug, currency }: { slug: string; currency: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  // after the page has painted: the profile never waits for this
  const [go, setGo] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setTimeout(() => setGo(true), 0));
    return () => cancelAnimationFrame(id);
  }, []);
  const q = useQuery({ queryKey: meKeys.recent, queryFn: ({ signal }) => recentlyViewed(signal), enabled: go, staleTime: 0 });
  const items = q.data?.products ?? [];
  return (
    <section className="mt-14" aria-labelledby="recent-title">
      <h2 id="recent-title" className="text-h2">{t('account.recent')}</h2>
      {q.isError ? (
        <p className="mt-4 text-muted-foreground">{t('account.recentFailed')} <button type="button" className="text-primary underline" onClick={() => void q.refetch()}>{t('common.retry')}</button></p>
      ) : q.isSuccess && items.length === 0 ? (
        <p className="mt-4 text-muted-foreground">{t('account.recentEmpty')}</p>
      ) : (
        <ul className="-mx-4 mt-6 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-5">
          {!q.isSuccess
            ? Array.from({ length: 5 }, (_, i) => <li key={i} className="w-[42%] shrink-0 sm:w-auto"><Skeleton className="aspect-square w-full rounded-card" /><Skeleton className="mt-3 h-4 w-4/5" /></li>)
            : items.map((p) => (
                <li key={p.product_id} className="group w-[42%] shrink-0 snap-start sm:w-auto">
                  <Link to={`/s/${slug}/p/${p.product_id}`} className="block">
                    <ProductArt id={p.product_id} category="" title={p.title} className="aspect-square w-full" />
                    <span className="mt-3 line-clamp-2 text-[15px] font-medium group-hover:underline"><bdi>{p.title}</bdi></span>
                  </Link>
                  <Money amount={p.price} currency={currency} className="mt-1 text-lg" amountClassName="price-mark" />
                  <p className="text-xs text-muted-foreground">{t('account.viewed', { when: formatRelative(p.last_seen, lang) })}</p>
                </li>
              ))}
        </ul>
      )}
    </section>
  );
}

export function Component() {
  const { t } = useTranslation();
  useTitle(t('nav.account'));
  const meQ = useMe();
  const d = meQ.data;
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12">
      <h1 className="text-h2">{t('nav.account')}</h1>
      <section className="mt-8 flex max-w-xl flex-col gap-5 rounded-store border bg-card p-5 sm:flex-row sm:items-center" aria-label={t('account.profile')}>
        {d?.store ? <StoreMark name={d.store.name} slug={d.store.slug} size="lg" /> : <Skeleton className="size-16 rounded-[16px]" />}
        <dl className="grid flex-1 grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">{t('auth.email')}</dt>
          <dd className="truncate font-medium">{d ? <bdi dir="ltr">{d.user.email}</bdi> : <Skeleton className="h-4 w-48" />}</dd>
          <dt className="text-muted-foreground">{t('account.roleLabel')}</dt>
          <dd className="font-medium">{d ? t(`account.role.${d.user.role}`) : <Skeleton className="h-4 w-20" />}</dd>
          <dt className="text-muted-foreground">{t('auth.store')}</dt>
          <dd className="min-w-0 font-medium">{d?.store ? <Link to={`/s/${d.store.slug}`} dir="auto" className="bidi-trunc hover:underline">{d.store.name}</Link> : <Skeleton className="h-4 w-40" />}</dd>
        </dl>
        <Button asChild variant="outline" className="self-start sm:self-center"><Link to="/account/orders">{t('nav.orders')}</Link></Button>
      </section>
      {d?.store && <Recent slug={d.store.slug} currency={d.store.currency} />}
    </div>
  );
}
