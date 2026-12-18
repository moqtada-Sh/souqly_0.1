import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/** "<page> · Souqly" in the browser tab while the page is open. */
export function useTitle(title: string | undefined) {
  const { t } = useTranslation();
  useEffect(() => {
    const brand = t('brand.name');
    document.title = title ? `${title} · ${brand}` : brand;
    return () => {
      document.title = brand;
    };
  }, [title, t]);
}
