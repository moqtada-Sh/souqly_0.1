// UI preferences kept in localStorage (not secrets): language, theme, DB Insight HUD.
import type { Locale } from '@/lib/format';

export type Theme = 'light' | 'dark' | 'system';
const K = { lang: 'souqly.lang', theme: 'souqly.theme', hud: 'souqly.hud' };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

function initialLang(): Locale {
  const v = read(K.lang);
  if (v === 'ar' || v === 'en') return v;
  return typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'ar' : 'en';
}

let lang: Locale = initialLang();
let theme: Theme = ((read(K.theme) as Theme) || 'system') as Theme;
let hud = read(K.hud) === '1';

const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
export const isDark = (t: Theme = theme) => t === 'dark' || (t === 'system' && !!media?.matches);

function applyTheme(animate: boolean) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add('theme-transition');
    setTimeout(() => root.classList.remove('theme-transition'), 300);
  }
  root.classList.toggle('dark', isDark());
}
media?.addEventListener('change', () => {
  if (theme === 'system') {
    applyTheme(false);
    emit();
  }
});

export const prefs = {
  getLang: () => lang,
  setLang(l: Locale) {
    lang = l;
    write(K.lang, l);
    document.documentElement.lang = l;
    document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
    emit();
  },
  getTheme: () => theme,
  setTheme(t: Theme) {
    theme = t;
    write(K.theme, t);
    applyTheme(true);
    emit();
  },
  getHud: () => hud,
  setHud(on: boolean) {
    hud = on;
    write(K.hud, on ? '1' : '0');
    emit();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
