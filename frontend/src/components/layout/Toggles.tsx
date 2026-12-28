import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip } from '@/components/ui/tooltip';
import { setLanguage, useLocale, useTheme } from '@/hooks/useStores';
import { isDark, prefs, type Theme } from '@/stores/prefs';
import { cn } from '@/lib/utils';

/** EN / ع switch. Shows the language you would switch TO, written in that language. */
export function LanguageToggle({ className }: { className?: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const next = lang === 'ar' ? 'en' : 'ar';
  return (
    <Tooltip content={t('prefs.switchTo')}>
      <Button
        variant="ghost"
        size="icon"
        // On English pages the label is the one Arabic glyph: the system font draws it, so the page does not download
        // the Arabic webfont (46 KB) for a single letter.
        className={cn('text-sm font-semibold', next === 'ar' && 'font-[system-ui]', className)}
        onClick={() => setLanguage(next)}
        aria-label={`${t('prefs.language')}: ${t('prefs.switchTo')}`}
        lang={next}
      >
        {t('prefs.switchToShort')}
      </Button>
    </Tooltip>
  );
}

export function ThemeToggle({ className }: { className?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const Icon = theme === 'system' ? Monitor : isDark(theme) ? Moon : Sun;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label={t('prefs.theme')}>
          <Icon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('prefs.theme')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => prefs.setTheme(v as Theme)}>
          <DropdownMenuRadioItem value="light"><Sun />{t('prefs.light')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon />{t('prefs.dark')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor />{t('prefs.system')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
