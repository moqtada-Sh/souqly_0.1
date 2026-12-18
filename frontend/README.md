# Souqly frontend

Vite + React 18 + TypeScript (strict), React Router data routers (every page a lazy chunk), TanStack Query,
Tailwind CSS 4 with design tokens as CSS variables, Radix primitives, i18next (English + Arabic, full RTL).
Spec: `docs/prompts/02-frontend.md`. API contract: `docs/api.md`.

## Run
```bash
cd frontend
npm install
npm run dev          # http://localhost:5173, proxies /api → http://localhost:4000 (SOUQLY_API to change)
npm run build        # logical-properties check + type-check + production build → dist/
npm run preview      # serves dist/ on :4173 with the same /api proxy
```

## Checks
| script | what |
|---|---|
| `npm test` | unit tests (Vitest): WCAG contrast of the tokens in both themes, ProductArt/StoreMark determinism, money/date formatting in both locales, api.ts error + Server-Timing parsing, session bootstrap, safe `next` |
| `npm run lint:logical` | fails on physical `ml-/mr-/pl-/pr-/left-/right-/text-left/border-l/rounded-r…` in `src/` (RTL guard) |
| `npm run screens` | Playwright (production build, API mocked, read-only): every shell in en/ar × light/dark × 390/1440 px, asserts no horizontal overflow, writes `evidence/frontend/screenshots/` + contact sheets |

## Layout
`src/lib/api.ts` (the one fetch wrapper) · `src/api/*` (typed endpoints) · `src/stores/` (auth session, UI prefs) ·
`src/i18n/{en,ar}.json` · `src/components/{ui,brand,layout}` · `src/pages/*` · `src/areas/{merchant,admin}.tsx`
(separate chunks) · `src/router.tsx` · `e2e/` (Playwright).

The session token is kept in memory and mirrored to `sessionStorage` (never `localStorage`); UI preferences
(language, theme, DB Insight) live in `localStorage`.
