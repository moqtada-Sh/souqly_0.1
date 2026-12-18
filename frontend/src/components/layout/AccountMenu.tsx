import { LayoutDashboard, LogIn, LogOut, Package, ShieldCheck, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { setLanguage, useLocale, useSession } from '@/hooks/useStores';
import { authStore } from '@/stores/auth';
import type { Locale } from '@/lib/format';

export function AccountMenu() {
  const { t } = useTranslation();
  const session = useSession();
  const lang = useLocale();
  const navigate = useNavigate();
  if (!session) {
    return (
      <Button asChild size="sm" className="h-9 max-sm:w-9 max-sm:px-0">
        <Link to="/login" aria-label={t('nav.login')}>
          <LogIn className="sm:hidden" aria-hidden="true" />
          <span className="max-sm:sr-only">{t('nav.login')}</span>
        </Link>
      </Button>
    );
  }
  const { user } = session;
  const initial = user.email.slice(0, 1).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('nav.account')} className="rounded-full">
          <span className="grid size-8 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{initial}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-foreground" dir="ltr">{user.email}</span>
          <span>{t(`account.role.${user.role}`)}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.role === 'customer' && (
          <>
            <DropdownMenuItem asChild><Link to="/account"><User />{t('nav.account')}</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/account/orders"><Package />{t('nav.orders')}</Link></DropdownMenuItem>
          </>
        )}
        {user.role === 'merchant' && (
          <DropdownMenuItem asChild><Link to="/merchant"><LayoutDashboard />{t('merchant.dashboard')}</Link></DropdownMenuItem>
        )}
        {user.role === 'admin' && (
          <DropdownMenuItem asChild><Link to="/admin"><ShieldCheck />{t('nav.adminArea')}</Link></DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('prefs.language')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={lang} onValueChange={(v) => setLanguage(v as Locale)}>
          <DropdownMenuRadioItem value="en" lang="en">English</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="ar" lang="ar">العربية</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            authStore.expire('logout');
            navigate('/');
          }}
        >
          <LogOut />
          {t('nav.logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
