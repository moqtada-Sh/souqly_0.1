import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import ar from './ar.json';
import { prefs } from '@/stores/prefs';

export const resources = { en: { translation: en }, ar: { translation: ar } } as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: prefs.getLang(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React escapes
  returnNull: false,
});

export default i18n;
