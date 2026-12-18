import { Menu, Search, ShoppingBag } from 'lucide-react';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { useHud, useSession } from '@/hooks/useStores';
import { prefs } from '@/stores/prefs';
import { cn } from '@/lib/utils';
import { AccountMenu } from './AccountMenu';
import { PageFallback } from './PageFallback';
import { LanguageToggle, ThemeToggle } from './Toggles';

function SearchTrigger({ className }: { className?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate('/search')}
      className={cn(
        'group flex h-10 w-full items-center gap-2.5 rounded-control border border-input bg-card px-3 text-sm text-muted-foreground shadow-soft transition-colors hover:border-primary/40',
        className,
      )}
    >
      <Search className="size-4" aria-hidden="true" />
      <span className="flex-1 truncate text-start">{t('nav.searchPlaceholder')}</span>
      <kbd className="hidden rounded-[6px] border bg-muted px-1.5 py-0.5 font-sans text-[11px] font-medium sm:inline" dir="ltr">
        Ctrl K
      </kbd>
    </button>
  );
}

function CartButton() {
  const { t } = useTranslation();
  const count = 0; // live count arrives with the cart (F2)
  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link to="/cart" aria-label={t('nav.cart')}>
        <ShoppingBag />
        {count > 0 && (
          <span className="num absolute -end-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-accent-foreground">
            {count}
          </span>
        )}
      </Link>
    </Button>
  );
}

function MobileNav() {
  const { t } = useTranslation();
  const session = useSession();
  const link = 'flex items-center rounded-control px-3 py-2.5 text-sm font-medium hover:bg-muted';
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label={t('nav.menu')}>
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="start" title={t('nav.menu')}>
        <nav className="flex flex-col gap-1 p-3">
          <Link className={link} to="/">{t('nav.home')}</Link>
          <Link className={link} to="/search">{t('nav.search')}</Link>
          <Link className={link} to="/cart">{t('nav.cart')}</Link>
          {session?.user.role === 'customer' && <Link className={link} to="/account/orders">{t('nav.orders')}</Link>}
          {!session && <Link className={link} to="/login">{t('nav.login')}</Link>}
          {!session && <Link className={link} to="/register">{t('nav.register')}</Link>}
        </nav>
      </SheetContent>
    </Sheet>
  );
}

function Header() {
  const { t } = useTranslation();
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-1.5 px-3 sm:gap-3 sm:px-6">
        <MobileNav />
        <Link to="/" className="rounded-control" aria-label={t('nav.home')}>
          <Logo responsive />
        </Link>
        <nav className="ms-6 hidden items-center gap-1 lg:flex" aria-label={t('nav.menu')}>
          <NavLink to="/" end className={({ isActive }) => cn('rounded-control px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground', isActive && 'text-foreground')}>
            {t('nav.stores')}
          </NavLink>
        </nav>
        <div className="mx-auto hidden w-full max-w-md md:block">
          <SearchTrigger />
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-0.5 md:ms-0">
          <Button asChild variant="ghost" size="icon" className="md:hidden">
            <Link to="/search" aria-label={t('nav.search')}><Search /></Link>
          </Button>
          <LanguageToggle />
          <ThemeToggle />
          <CartButton />
          <div className="ms-1.5"><AccountMenu /></div>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const { t } = useTranslation();
  const hud = useHud();
  const col = 'flex flex-col gap-2.5 text-sm';
  const a = 'text-muted-foreground hover:text-foreground';
  return (
    <footer className="mt-24 border-t bg-muted/40">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="flex max-w-sm flex-col gap-4">
          <Logo />
          <p className="text-sm leading-relaxed text-muted-foreground">{t('footer.about')}</p>
        </div>
        <div className={col}>
          <h2 className="font-semibold">{t('footer.shop')}</h2>
          <Link className={a} to="/">{t('nav.stores')}</Link>
          <Link className={a} to="/search">{t('nav.search')}</Link>
          <Link className={a} to="/account/orders">{t('nav.orders')}</Link>
        </div>
        <div className={col}>
          <h2 className="font-semibold">{t('footer.sell')}</h2>
          <Link className={a} to="/login">{t('merchant.dashboard')}</Link>
          <Link className={a} to="/register">{t('nav.register')}</Link>
        </div>
        <div className={col}>
          <h2 className="font-semibold">{t('footer.platform')}</h2>
          <Link className={a} to="/">{t('footer.howItWorks')}</Link>
          <label className="flex items-center gap-2.5 text-muted-foreground">
            <Switch checked={hud} onCheckedChange={(v) => prefs.setHud(v)} aria-label={t('prefs.dbInsight')} />
            {t('prefs.dbInsight')}
          </label>
        </div>
      </div>
      <Separator />
      <p className="mx-auto max-w-7xl px-4 py-6 text-xs text-muted-foreground sm:px-6">{t('footer.rights', { year: new Date().getFullYear() })}</p>
    </footer>
  );
}

export function ShopShell() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-card focus:px-3 focus:py-2 focus:shadow-lifted">
        {t('nav.skipToContent')}
      </a>
      <Header />
      <main id="main" className="flex-1">
        <Suspense fallback={<PageFallback />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
