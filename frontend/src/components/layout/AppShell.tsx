// Merchant / admin shell: collapsible sidebar (icons + labels, rail mode), top bar with the store name, search,
// language, theme and account. On small screens the sidebar becomes a sheet from the start side.
import { bootDone } from '@/lib/boot';
import { useQuery } from '@tanstack/react-query';
import {
  Activity, BarChart3, Boxes, Building2, ChevronsLeft, Database, LayoutDashboard, Menu, Package, Search, Store, Users, type LucideIcon,
} from 'lucide-react';
import { Suspense, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { authKeys, me } from '@/api/auth';
import { Logo, LogoMark } from '@/components/brand/Logo';
import { StoreMark } from '@/components/brand/StoreMark';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useLocale } from '@/hooks/useStores';
import { Hud } from '@/components/hud/Hud';
import { PaletteHost } from '@/components/palette/PaletteHost';
import { palette } from '@/components/palette/palette-store';
import { AccountMenu } from './AccountMenu';
import { DirIcon } from './DirIcon';
import { PageFallback } from './PageFallback';
import { LanguageToggle, ThemeToggle } from './Toggles';

type Area = 'merchant' | 'admin';
interface Item {
  to: string;
  key: string;
  icon: LucideIcon;
  end?: boolean;
}
const NAV: Record<Area, Item[]> = {
  merchant: [
    { to: '/merchant', key: 'merchant.dashboard', icon: LayoutDashboard, end: true },
    { to: '/merchant/products', key: 'merchant.products', icon: Boxes },
    { to: '/merchant/orders', key: 'merchant.orders', icon: Package },
    { to: '/merchant/customers', key: 'merchant.customers', icon: Users },
  ],
  admin: [
    { to: '/admin', key: 'admin.report', icon: BarChart3, end: true },
    { to: '/admin/tenants', key: 'admin.tenants', icon: Building2 },
    { to: '/admin/stores', key: 'admin.stores', icon: Store },
    { to: '/admin/health', key: 'admin.health', icon: Activity },
    { to: '/admin/shards', key: 'admin.shards', icon: Database },
  ],
};

const RAIL_KEY = 'souqly.rail';

// `inverse`: on the ink sidebar; otherwise inside the mobile sheet (paper background).
function NavList({ area, rail, onNavigate, inverse = false }: { area: Area; rail: boolean; onNavigate?: () => void; inverse?: boolean }) {
  const { t } = useTranslation();
  const side = useLocale() === 'ar' ? 'left' : 'right'; // Radix sides are physical: the tooltip opens toward the content
  return (
    <nav className="flex flex-col gap-1" aria-label={t(area === 'admin' ? 'nav.adminArea' : 'nav.merchantArea')}>
      {NAV[area].map((it) => {
        const link = (
          <NavLink
            key={it.to}
            to={it.to}
            end={it.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex h-10 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors',
                inverse ? 'text-sidebar-foreground hover:bg-sidebar-muted hover:text-white' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                rail && 'justify-center px-0',
                isActive && (inverse ? 'bg-sidebar-active text-sidebar-active-foreground hover:bg-sidebar-active hover:text-sidebar-active-foreground' : 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'),
              )
            }
          >
            <it.icon className="size-[18px] shrink-0" aria-hidden="true" />
            <span className={cn(rail && 'sr-only')}>{t(it.key)}</span>
          </NavLink>
        );
        return rail ? (
          <Tooltip key={it.to} content={t(it.key)} side={side}>
            {link}
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

function StoreBadge({ area }: { area: Area }) {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: authKeys.me, queryFn: ({ signal }) => me(signal), staleTime: 5 * 60_000 });
  if (area === 'admin') return <Badge tone="admin">{t('account.role.admin')}</Badge>;
  if (q.isPending) return <Skeleton className="h-6 w-44" />;
  const store = q.data?.store;
  if (!store) return null;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <StoreMark name={store.name} slug={store.slug} size="sm" />
      <span className="truncate text-sm font-semibold" dir="auto">{store.name}</span>
      <Badge className="hidden sm:inline-flex">{store.currency}</Badge>
    </span>
  );
}

export function AppShell({ area }: { area: Area }) {
  useLayoutEffect(bootDone, []);
  const { t } = useTranslation();
  const [rail, setRail] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleRail = () =>
    setRail((r) => {
      try {
        localStorage.setItem(RAIL_KEY, r ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !r;
    });

  return (
    <div className="flex min-h-dvh bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-card focus:px-3 focus:py-2">
        {t('nav.skipToContent')}
      </a>
      {/* The column stretches to the page height in the sidebar colour; the sidebar inside stays pinned at the
          viewport height (sticky, h-dvh), so a long page never shows the page background under it. */}
      <div className="hidden shrink-0 bg-sidebar md:block">
      <aside
        className={cn(
          'sticky top-0 flex h-dvh flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-out',
          rail ? 'w-[72px]' : 'w-64',
        )}
      >
        <div className={cn('flex h-16 items-center gap-2 border-b border-sidebar-border px-4', rail && 'justify-center px-0')}>
          <Link to={area === 'admin' ? '/admin' : '/merchant'} aria-label={t('brand.name')} className="rounded-control">
            {rail ? <LogoMark /> : <Logo tone="inverse" />}
          </Link>
          {!rail && area === 'admin' && <Badge tone="admin" className="ms-auto">{t('account.role.admin')}</Badge>}
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <NavList area={area} rail={rail} inverse />
        </div>
        <div className="flex flex-col gap-1 border-t border-sidebar-border p-3">
          <Link
            to="/"
            className={cn('flex h-10 items-center gap-3 rounded-control px-3 text-sm hover:bg-sidebar-muted hover:text-white', rail && 'justify-center px-0')}
          >
            <DirIcon icon={ChevronsLeft} className="size-[18px]" />
            <span className={cn(rail && 'sr-only')}>{t('nav.backToShop')}</span>
          </Link>
          <Button variant="ghost" size="sm" onClick={toggleRail} className={cn('h-9 justify-start gap-3 px-3 text-sidebar-foreground hover:bg-sidebar-muted hover:text-white', rail && 'justify-center px-0')} aria-label={t(rail ? 'nav.expand' : 'nav.collapse')} aria-expanded={!rail}>
            <DirIcon icon={ChevronsLeft} className={cn('size-[18px] transition-transform', rail && 'rotate-180')} />
            <span className={cn(rail && 'sr-only')}>{t('nav.collapse')}</span>
          </Button>
        </div>
      </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={cn('sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur-md sm:px-6', area === 'admin' && 'border-t-[3px] border-t-admin')}>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden" aria-label={t('nav.menu')}>
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="start" title={t(area === 'admin' ? 'nav.adminArea' : 'nav.merchantArea')}>
              <div className="p-3">
                <NavList area={area} rail={false} onNavigate={() => setMobileOpen(false)} />
              </div>
            </SheetContent>
          </Sheet>
          <div className="min-w-0 flex-1">
            <StoreBadge area={area} />
          </div>
          <Button variant="ghost" size="icon" aria-label={t('nav.search')} onClick={() => palette.open()}>
            <Search />
          </Button>
          <LanguageToggle />
          <ThemeToggle />
          <div className="ms-1"><AccountMenu /></div>
        </header>
        <main id="main" className="flex-1">
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <PaletteHost />
      <Hud />
    </div>
  );
}
