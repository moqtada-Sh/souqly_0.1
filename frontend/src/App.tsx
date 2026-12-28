import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { RouterProvider } from 'react-router-dom';
import { Toaster, toast } from '@/lib/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useLocale, useTheme } from '@/hooks/useStores';
import { queryClient } from '@/lib/query';
import { router } from '@/router';
import { safeNext } from '@/routes/next';
import { authStore } from '@/stores/auth';
import { isDark } from '@/stores/prefs';

/** A 401 TOKEN_EXPIRED/INVALID from any call (or the expiry timer) → toast + back to login with `next`. */
function useSessionExpiry() {
  const { t } = useTranslation();
  useEffect(
    () =>
      authStore.onExpire((reason) => {
        queryClient.clear();
        if (reason === 'logout') return;
        toast.warning(t(reason === 'expired' ? 'session.expired' : 'session.invalid'));
        const here = window.location.pathname + window.location.search;
        void router.navigate(`/login?next=${encodeURIComponent(safeNext(here))}`, { replace: true });
      }),
    [t],
  );
}

export function App() {
  const lang = useLocale();
  const theme = useTheme();
  useSessionExpiry();
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <RouterProvider router={router} />
        <Toaster
          position={lang === 'ar' ? 'bottom-left' : 'bottom-right'}
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          theme={isDark(theme) ? 'dark' : 'light'}
          richColors
          closeButton
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
