// Merchant / admin shell: collapsible sidebar (icons + labels, rail mode), top bar with the store name, search,
// language, theme and account. On small screens the sidebar becomes a sheet from the start side.
import { useQuery } from '@tanstack/react-query';
import {
  Activity, BarChart3, Boxes, Building2, ChevronsLeft, LayoutDashboard, Menu, Package, Search, Store, Users, type LucideIcon,
} from 'lucide-react';
import { Suspense, useState } from 'react';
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
  ],
};

const RAIL_KEY = 'souqly.rail';

function NavList({ area, rail, onNavigate }: { area: Area; rail: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const side = useLocale() === 'ar' ? 'left' : 'right'; // Radix sides are physical: the tooltip opens toward the content
  const activeTone = area === 'admin' ? 'bg-admin/12 text-admin' : 'bg-primary/10 text-primary';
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
                'flex h-10 items-center gap-3 rounded-control px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                rail && 'justify-center px-0',
                isActive && activeTone,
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
    <div className="flex min-h-dvh bg-muted/30">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-card focus:px-3 focus:py-2">
        {t('nav.skipToContent')}
      </a>
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-e bg-card transition-[width] duration-200 ease-out md:flex',
          rail ? 'w-[72px]' : 'w-64',
        )}
      >
        <div className={cn('flex h-16 items-center border-b px-4', rail && 'justify-center px-0')}>
          <Link to={area === 'admin' ? '/admin' : '/merchant'} aria-label={t('brand.name')}>
            {rail ? <LogoMark /> : <Logo />}
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <NavList area={area} rail={rail} />
        </div>
        <div className={cn('flex flex-col gap-1 border-t p-3')}>
          <Link
            to="/"
            className={cn('flex h-10 items-center gap-3 rounded-control px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground', rail && 'justify-center px-0')}
          >
            <DirIcon icon={ChevronsLeft} className="size-[18px]" />
            <span className={cn(rail && 'sr-only')}>{t('nav.backToShop')}</span>
          </Link>
          <Button variant="ghost" size="sm" onClick={toggleRail} className={cn('h-9 justify-start gap-3 px-3 text-muted-foreground', rail && 'justify-center px-0')} aria-label={t(rail ? 'nav.expand' : 'nav.collapse')} aria-expanded={!rail}>
            <DirIcon icon={ChevronsLeft} className={cn('size-[18px] transition-transform', rail && 'rotate-180')} />
            <span className={cn(rail && 'sr-only')}>{t('nav.collapse')}</span>
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={cn('sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur-md sm:px-6', area === 'admin' && 'border-t-2 border-t-admin')}>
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
          <Button variant="ghost" size="icon" aria-label={t('nav.search')}>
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
    </div>
  );
}
