// English is bundled; Arabic (ar.json) is a separate chunk loaded only when the UI is in Arabic.
// The merchant (and later admin) pages' strings are area bundles, loaded with their area's chunk, so the
// shopper's first load does not carry them (spec §8, initial JS ≤ 180 KB gzip).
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

type Area = 'merchant' | 'admin';
const AREAS: Record<Area, Record<Locale, () => Promise<{ default: object }>>> = {
  merchant: { en: () => import('./areas/merchant.en.json'), ar: () => import('./areas/merchant.ar.json') },
  admin: { en: () => import('./areas/admin.en.json'), ar: () => import('./areas/admin.ar.json') },
};
const areasLoaded = new Set<Area>();
const areaBundles = new Map<string, Promise<void>>();
function addArea(a: Area, l: Locale): Promise<void> {
  const k = `${a}|${l}`;
  let p = areaBundles.get(k);
  if (!p) {
    // deep merge into the one namespace: t('merchant.dash.revenue') works like any other key
    p = AREAS[a][l]().then((m) => void i18n.addResourceBundle(l, 'translation', m.default, true, false));
    areaBundles.set(k, p);
  }
  return p;
}
/** Load an area's strings (English as fallback, plus the current language). Awaited by the area's chunk. */
export function loadArea(a: Area): Promise<void> {
  areasLoaded.add(a);
  const l = prefs.getLang();
  return Promise.all([addArea(a, 'en'), l === 'en' ? undefined : addArea(a, l)]).then(() => undefined);
}

const loading = new Map<Locale, Promise<void>>();
/** Make sure a locale's strings are loaded (Arabic on demand), then switch to it. */
export function loadLocale(l: Locale): Promise<void> {
  const areas = () => Promise.all([...areasLoaded].map((a) => addArea(a, l)));
  if (l === 'en' || i18n.hasResourceBundle(l, 'translation')) return areas().then(() => i18n.changeLanguage(l)).then(() => undefined);
  let p = loading.get(l);
  if (!p) {
    p = import('./ar.json').then((m) => {
      i18n.addResourceBundle('ar', 'translation', m.default, true, true);
    });
    loading.set(l, p);
  }
  return p.then(areas).then(() => i18n.changeLanguage(l)).then(() => undefined);
}

/** Called once before the first render, so an Arabic session never flashes English. */
export const i18nReady = loadLocale(prefs.getLang());

export default i18n;
