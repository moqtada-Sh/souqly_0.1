// Command palette (Ctrl/⌘ + K): cross-store product search (/api/search, 250 ms debounce, ≥ 2 characters,
// results grouped by store), recent searches, and quick actions for the signed-in role. Keyboard-first (cmdk).
import * as D from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import {
  Activity, BarChart3, Boxes, Clock, CornerDownLeft, Languages, LayoutDashboard, Moon, Package, Search, ShoppingBag, Store, Sun, Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { catalogKeys, searchAll } from '@/api/catalog';
import { ProductArt } from '@/components/brand/ProductArt';
import { setLanguage, useLocale, useSession } from '@/hooks/useStores';
import { formatNumber } from '@/lib/format';
import { isDark, prefs } from '@/stores/prefs';
import { palette, recentSearches, rememberSearch } from './palette-store';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const item =
  'flex cursor-default select-none items-center gap-3 rounded-control px-3 py-2.5 text-sm outline-none data-[selected=true]:bg-primary/10 data-[selected=true]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';
const group = 'px-1.5 pb-1.5 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground';

export default function CommandPalette({ open }: { open: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useLocale();
  const session = useSession();
  const [q, setQ] = useState('');
  useEffect(() => {
    if (open) setQ(palette.initialQuery());
  }, [open]);
  const term = useDebounced(q.trim(), 250);
  const enabled = term.length >= 2;
  const res = useQuery({
    queryKey: catalogKeys.search(term),
    queryFn: ({ signal }) => searchAll(term, signal),
    enabled,
    staleTime: 60_000,
  });

  const grouped = useMemo(() => {
    const m = new Map<string, { name: string; slug: string; items: NonNullable<typeof res.data>['products'] }>();
    for (const p of res.data?.products ?? []) {
      const g = m.get(p.store.slug) ?? { name: p.store.name, slug: p.store.slug, items: [] };
      g.items.push(p);
      m.set(p.store.slug, g);
    }
    return [...m.values()];
  }, [res.data]);

  const go = (to: string) => {
    palette.close();
    navigate(to);
  };
  const searchPage = (query: string) => {
    rememberSearch(query);
    go(`/search?q=${encodeURIComponent(query)}`);
  };
  const role = session?.user.role;
  const recent = recentSearches();

  const act = (icon: ReactNode, label: string, run: () => void, value?: string) => (
    <Command.Item className={item} onSelect={run} value={value ?? label}>
      {icon}
      {label}
    </Command.Item>
  );

  return (
    <D.Root open={open} onOpenChange={(o) => (o ? palette.open() : palette.close())}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[hsl(223_44%_8%/0.45)] backdrop-blur-[2px] data-[state=open]:animate-[fade-in_150ms_ease-out]" />
        <D.Content
          className="fixed inset-x-3 top-[12vh] z-50 mx-auto max-w-2xl overflow-hidden rounded-store border bg-popover text-popover-foreground shadow-lifted outline-none data-[state=open]:animate-[menu-in_160ms_ease-out]"
          aria-describedby={undefined}
        >
          <D.Title className="sr-only">{t('palette.title')}</D.Title>
          <Command shouldFilter={false} loop label={t('palette.title')}>
            <div className="flex items-center gap-3 border-b px-4">
              <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Command.Input
                value={q}
                onValueChange={setQ}
                placeholder={t('palette.placeholder')}
                className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
                onKeyDown={(e) => {
                  // Enter with nothing highlighted → the full results page
                  if (e.key === 'Enter' && q.trim().length >= 2 && !document.querySelector('[cmdk-item][data-selected="true"]')) searchPage(q.trim());
                }}
              />
              <kbd className="rounded-[6px] border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground" dir="ltr">Esc</kbd>
            </div>
            <Command.List className="max-h-[min(60vh,28rem)] overflow-y-auto overscroll-contain py-1.5">
              {enabled && res.isFetching && !res.data && (
                <Command.Loading>
                  <p className="px-4 py-6 text-sm text-muted-foreground">{t('palette.searching')}</p>
                </Command.Loading>
              )}
              {enabled && res.data && res.data.products.length === 0 && (
                <p className="px-4 py-6 text-sm text-muted-foreground">{t('palette.noResults', { q: term })}</p>
              )}
              {q.trim().length > 0 && q.trim().length < 2 && <p className="px-4 py-6 text-sm text-muted-foreground">{t('palette.minChars')}</p>}

              {enabled && (
                <Command.Group className={group}>
                  {act(<CornerDownLeft className="rtl:-scale-x-100" />, t('palette.searchAll', { q: term }), () => searchPage(term), `search-all ${term}`)}
                </Command.Group>
              )}

              {grouped.map((g) => (
                <Command.Group key={g.slug} heading={g.name} className={group}>
                  {g.items.map((p) => (
                    <Command.Item
                      key={p.id}
                      value={`p-${p.id}`}
                      className={item}
                      onSelect={() => {
                        rememberSearch(term);
                        go(`/s/${g.slug}/p/${p.id}`);
                      }}
                    >
                      <ProductArt id={p.id} category="" title={p.title} size="xs" className="size-8 shrink-0" />
                      <span className="min-w-0 flex-1 truncate" dir="auto">{p.title}</span>
                      <span className="font-display num font-bold">{formatNumber(p.price, lang, { minimumFractionDigits: 2 })}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}

              {!q && recent.length > 0 && (
                <Command.Group heading={t('palette.recent')} className={group}>
                  {recent.map((r) => (
                    <Command.Item key={r} value={`recent ${r}`} className={item} onSelect={() => setQ(r)}>
                      <Clock />
                      <span dir="auto">{r}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {!q && (
                <Command.Group heading={t('palette.actions')} className={group}>
                  {act(<Store />, t('palette.goStores'), () => go('/'))}
                  {act(<ShoppingBag />, t('palette.goCart'), () => go('/cart'))}
                  {role === 'customer' && act(<Package />, t('nav.orders'), () => go('/account/orders'))}
                  {role === 'merchant' && (
                    <>
                      {act(<LayoutDashboard />, t('merchant.dashboard'), () => go('/merchant'))}
                      {act(<Boxes />, t('merchant.products'), () => go('/merchant/products'))}
                      {act(<Package />, t('merchant.orders'), () => go('/merchant/orders'))}
                      {act(<Users />, t('merchant.customers'), () => go('/merchant/customers'))}
                    </>
                  )}
                  {role === 'admin' && (
                    <>
                      {act(<BarChart3 />, t('admin.report'), () => go('/admin'))}
                      {act(<Store />, t('admin.stores'), () => go('/admin/stores'))}
                      {act(<Activity />, t('admin.health'), () => go('/admin/health'))}
                    </>
                  )}
                  {act(isDark() ? <Sun /> : <Moon />, t(isDark() ? 'palette.lightTheme' : 'palette.darkTheme'), () => prefs.setTheme(isDark() ? 'light' : 'dark'))}
                  {act(<Languages />, t('palette.switchLanguage'), () => setLanguage(lang === 'ar' ? 'en' : 'ar'))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
