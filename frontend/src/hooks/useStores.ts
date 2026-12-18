import { useSyncExternalStore } from 'react';
import i18n from '@/i18n';
import type { Locale } from '@/lib/format';
import { authStore } from '@/stores/auth';
import { prefs } from '@/stores/prefs';

export function useSession() {
  return useSyncExternalStore(authStore.subscribe, authStore.get, authStore.get);
}

export function useLocale(): Locale {
  return useSyncExternalStore(prefs.subscribe, prefs.getLang, prefs.getLang);
}
export function setLanguage(l: Locale) {
  prefs.setLang(l);
  void i18n.changeLanguage(l);
}
export function useTheme() {
  return useSyncExternalStore(prefs.subscribe, prefs.getTheme, prefs.getTheme);
}
export function useHud() {
  return useSyncExternalStore(prefs.subscribe, prefs.getHud, prefs.getHud);
}
