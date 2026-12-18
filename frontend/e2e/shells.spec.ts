// F0 screenshot grid: every shell in en/ar × light/dark × mobile/desktop.
// Writes evidence/frontend/screenshots/{en,ar}-{light,dark}-{mobile,desktop}/<page>.png; e2e/contact-sheet.mjs then
// builds one grid image per page. Also asserts there is no horizontal overflow (catches RTL layout breaks).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../evidence/frontend/screenshots');
const LANGS = ['en', 'ar'] as const;
const THEMES = ['light', 'dark'] as const;
const VIEWPORTS = { mobile: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } } as const;

// A display-only session (the server never sees it: every /api call is mocked below).
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = (role: 'merchant' | 'admin') => ({
  token: `${b64({ alg: 'HS256' })}.${b64({ sub: 1, role })}.sig`,
  expiresAt: new Date(Date.now() + 3600e3).toISOString(),
  user: { id: 1, role, email: role === 'admin' ? 'admin@souqly.test' : 'merchant201@souqly.test', storeId: role === 'admin' ? null : 201, customerId: null },
});

const PAGES = [
  { name: 'home', path: '/' },
  { name: 'merchant', path: '/merchant', role: 'merchant' as const },
  { name: 'admin', path: '/admin/health', role: 'admin' as const },
  { name: 'not-found', path: '/no-such-page' },
];

async function prepare(page: Page, lang: string, theme: string, role?: 'merchant' | 'admin') {
  await page.addInitScript(
    ([l, t, s]) => {
      localStorage.setItem('souqly.lang', l as string);
      localStorage.setItem('souqly.theme', t as string);
      if (s) sessionStorage.setItem('souqly.session', s as string);
    },
    [lang, theme, role ? JSON.stringify(session(role)) : ''],
  );
  await page.route('**/api/**', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: r.request().url().includes('/auth/me')
        ? JSON.stringify({ user: session(role ?? 'merchant').user, store: { id: 201, slug: 'souqly-demo-store', name: 'Souqly Demo Store (test data)', currency: 'USD' } })
        : '{}',
    }),
  );
}

for (const lang of LANGS)
  for (const theme of THEMES)
    for (const [vp, size] of Object.entries(VIEWPORTS))
      test(`${lang}-${theme}-${vp}`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: size, colorScheme: theme, reducedMotion: 'reduce', locale: lang === 'ar' ? 'ar' : 'en-US' });
        const dir = join(OUT, `${lang}-${theme}-${vp}`);
        mkdirSync(dir, { recursive: true });
        for (const p of PAGES) {
          const page = await ctx.newPage();
          await prepare(page, lang, theme, p.role);
          await page.goto(p.path);
          await page.waitForLoadState('networkidle');
          await page.evaluate(() => document.fonts.ready);
          // No horizontal overflow in either direction (an RTL overflow shows up as a page shifted sideways).
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow, `${p.name}: horizontal overflow ${overflow}px`).toBeLessThanOrEqual(0);
          await page.screenshot({ path: join(dir, `${p.name}.png`), fullPage: vp === 'mobile' ? false : true });
          await page.close();
        }
        await ctx.close();
      });
