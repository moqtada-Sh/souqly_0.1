// English is bundled; Arabic (ar.json) is a separate chunk loaded only when the UI is in Arabic.
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import type { Locale } from '@/lib/format';
import { prefs } from '@/stores/prefs';

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React escapes
  returnNull: false,
  partialBundledLanguages: true,
});

const loading = new Map<Locale, Promise<void>>();
/** Make sure a locale's strings are loaded (Arabic on demand), then switch to it. */
export function loadLocale(l: Locale): Promise<void> {
  if (l === 'en' || i18n.hasResourceBundle(l, 'translation')) return i18n.changeLanguage(l).then(() => undefined);
  let p = loading.get(l);
  if (!p) {
    p = import('./ar.json').then((m) => {
      i18n.addResourceBundle('ar', 'translation', m.default, true, true);
    });
    loading.set(l, p);
  }
  return p.then(() => i18n.changeLanguage(l)).then(() => undefined);
}

/** Called once before the first render, so an Arabic session never flashes English. */
export const i18nReady = loadLocale(prefs.getLang());

export default i18n;
