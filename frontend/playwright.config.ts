import { defineConfig } from '@playwright/test';

// screens: the F0 shell grid against the production build (vite preview). The API is mocked in the test, so this
// suite needs no backend and writes nothing.
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: true,
  reporter: 'list',
  // test-results/ (error-context.md holds typed input values) is deleted after every run; it is also git-ignored
  globalTeardown: './e2e/teardown.ts',
  use: { baseURL: 'http://localhost:4173', reducedMotion: 'reduce' },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
  projects: [
    { name: 'screens', testMatch: /shells\.spec\.ts/ },
    // polish: before/after screenshots of every page (real API, GET only), POLISH_PHASE=before|after
    { name: 'polish', testMatch: /polish\.spec\.ts/ },
    // home: real API through the preview proxy (GET only); start the backend first
    { name: 'home', testMatch: /home\.spec\.ts/ },
    // browse (F1): home, store, product, search screenshots + timings; real API, GET only
    { name: 'browse', testMatch: /browse\.spec\.ts/ },
    // f2: shopper flow; real API GET only + mocked filled states, every non-GET aborted; demo shopper of store 201
    { name: 'f2', testMatch: /f2\.spec\.ts/ },
    // f3: merchant pages (store 201 + store 1), GET only; screenshots + timings
    { name: 'f3', testMatch: /f3\.spec\.ts/ },
    // f4: admin pages, GET only (+ sign-ins from Node); screenshots, health polling + violation counter, HUD vs log, timings
    { name: 'f4', testMatch: /f4\.spec\.ts/ },
    // checkout-201: WRITES on the demo store (real checkout, keeps one order). Only on purpose, after npm run build:demo
    { name: 'checkout-201', testMatch: /checkout-201\.spec\.ts/ },
    // merchant-201: WRITES on the demo store (F3: merchant201 fulfils the kept demo order). Only on purpose
    { name: 'merchant-201', testMatch: /merchant-201\.spec\.ts/ },
    // merchant-edits-201: WRITES on the demo store (+10, price, visible switch, new product), then restoreDemo. On purpose only
    { name: 'merchant-edits-201', testMatch: /merchant-edits-201\.spec\.ts/ },
    // journey-201 (F5): WRITES on the demo store: keyboard purchase, fulfil, decline, then restoreDemo. Needs npm run build:demo
    { name: 'journey-201', testMatch: /journey-201\.spec\.ts/ },
  ],
});
