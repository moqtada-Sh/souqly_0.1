import { useSyncExternalStore } from 'react';
import { loadLocale } from '@/i18n';
import type { Locale } from '@/lib/format';
import { authStore } from '@/stores/auth';
import { prefs } from '@/stores/prefs';

export function useSession() {
  return useSyncExternalStore(authStore.subscribe, authStore.get, authStore.get);
}

export function useLocale(): Locale {
  return useSyncExternalStore(prefs.subscribe, prefs.getLang, prefs.getLang);
}
/** Load the strings first, then flip lang/dir, so the page never shows a mixed state. */
export function setLanguage(l: Locale) {
  void loadLocale(l).then(() => prefs.setLang(l));
}
export function useTheme() {
  return useSyncExternalStore(prefs.subscribe, prefs.getTheme, prefs.getTheme);
}
export function useHud() {
  return useSyncExternalStore(prefs.subscribe, prefs.getHud, prefs.getHud);
}
