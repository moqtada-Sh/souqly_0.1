// Home page against the REAL API (vite preview proxies /api to the backend on :4000). Read-only: every request
// that is not a GET is aborted, so this suite can never write. Needs the backend running.
// Writes evidence/frontend/screenshots/home/<lang>-<theme>-<viewport>.png and products-section.png.
import { expect, test, type Browser } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../evidence/frontend/screenshots/home');
mkdirSync(OUT, { recursive: true });
const VIEWPORTS = { mobile: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } } as const;

async function open(browser: Browser, lang: 'en' | 'ar', theme: 'light' | 'dark', vp: keyof typeof VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: theme, locale: lang === 'ar' ? 'ar' : 'en-US' });
  const page = await ctx.newPage();
  await page.addInitScript(([l, t]) => {
    localStorage.setItem('souqly.lang', l!);
    localStorage.setItem('souqly.theme', t!);
  }, [lang, theme]);
  await page.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  await page.goto('/');
  // real data on screen: doors, product tiles and store cards
  await expect(page.locator('.arcade-track a').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#new article').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#stores a').first()).toBeVisible({ timeout: 30_000 });
  // freeze the arcade at its first frame so the picture is stable
  await page.addStyleTag({ content: '.arcade-track{animation-play-state:paused!important;animation-delay:0s!important}' });
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(0);
  return { ctx, page };
}

const SHOTS = [
  ['en', 'light', 'desktop'],
  ['ar', 'dark', 'desktop'],
  ['en', 'light', 'mobile'],
  ['ar', 'light', 'mobile'],
  ['en', 'dark', 'desktop'],
] as const;

for (const [lang, theme, vp] of SHOTS)
  test(`home ${lang}-${theme}-${vp}`, async ({ browser }) => {
    const { ctx, page } = await open(browser, lang, theme, vp);
    await page.screenshot({ path: join(OUT, `${lang}-${theme}-${vp}.png`), fullPage: true });
    await ctx.close();
  });

test('products section (hover shows +)', async ({ browser }) => {
  const { ctx, page } = await open(browser, 'en', 'light', 'desktop');
  await page.addStyleTag({ content: 'header{position:static!important}' });
  const section = page.locator('#new');
  await section.scrollIntoViewIfNeeded();
  await section.locator('article').nth(1).hover();
  await page.waitForTimeout(250);
  await section.screenshot({ path: join(OUT, 'products-section.png') });
  await ctx.close();
});

test('store cards (hover border in the store colour)', async ({ browser }) => {
  const { ctx, page } = await open(browser, 'en', 'light', 'desktop');
  await page.addStyleTag({ content: 'header{position:static!important}' });
  const section = page.locator('#stores');
  await section.scrollIntoViewIfNeeded();
  await section.locator('a').nth(1).hover();
  await page.waitForTimeout(250);
  await section.screenshot({ path: join(OUT, 'stores-section.png') });
  await ctx.close();
});
