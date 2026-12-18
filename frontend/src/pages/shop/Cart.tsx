// The cart page: the same component as the drawer. After a 409 at checkout the failing line is marked
// (router state `highlight`) and scrolled into view.
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { CartView } from '@/components/cart/CartView';
import { useTitle } from '@/hooks/useTitle';

export function Component() {
  const { t } = useTranslation();
  useTitle(t('pages.cart'));
  const highlight = (useLocation().state as { highlight?: number } | null)?.highlight;
  useEffect(() => {
    if (highlight) setTimeout(() => document.querySelector(`[data-product="${highlight}"]`)?.scrollIntoView({ block: 'center' }), 300);
  }, [highlight]);
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12">
      <h1 className="text-h2">{t('pages.cart')}</h1>
      <div className="mt-8"><CartView variant="page" highlight={highlight} /></div>
    </div>
  );
}
