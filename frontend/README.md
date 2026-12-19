# Souqly frontend

The web app of Souqly, a multi-tenant marketplace: shoppers browse and buy in one store at a time, merchants run
their store, the platform admin watches the whole platform. Every page shows how long the database took (the
"DB Insight" HUD), because the app is the live demo of a database course project.

Vite 8 · React 18 · TypeScript (strict) · React Router 6 data router (every page a lazy chunk) · TanStack Query 5 ·
Tailwind CSS 4 with design tokens as CSS variables · Radix primitives · i18next (English + Arabic, full RTL) ·
react-hook-form + zod · Recharts (merchant/admin only, lazy) · Vitest + Playwright.

Spec: `docs/prompts/02-frontend.md`. API contract: `docs/api.md`.

## Run

Needs the backend on `http://localhost:4000` (see `backend/`), which needs the SSH tunnel to MySQL and Redis.

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173, proxies /api → SOUQLY_API (default http://localhost:4000)
npm run build        # logical-properties check + type-check + production build → dist/
npm run preview      # serves dist/ on http://localhost:4173 with the same /api proxy
```

The browser always talks to `/api` on the frontend's own origin (Vite proxies it), so the HUD can read
`Server-Timing` and `X-Response-Time` without CORS rules.

## Environment

| variable | where | what |
|---|---|---|
| `SOUQLY_API` | shell or `.env.local` | backend origin for the dev/preview proxy and the Playwright suites (default `http://localhost:4000`) |
| `VITE_DEMO_TOOLS=1` | build time | shows the "simulate a declined payment" switch in a normal production build (it is always on in `npm run dev` and in `npm run build:demo`) |
| `DEMO_SHOPPER_EMAIL`, `DEMO_SHOPPER_PASSWORD` | `frontend/.env.local` | shopper of the demo store 201, for the Playwright suites |
| `DEMO_MERCHANT_EMAIL`, `DEMO_MERCHANT_PASSWORD` | `frontend/.env.local` | merchant of store 201 (the read-only suites also sign in as `merchant1@…` with the same demo password) |
| `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` | `frontend/.env.local` | platform admin, for the F4 suite |
| `BACKEND_LOG` | shell | path of the running backend's log file; enables the HUD-vs-log check in the F4 suite |

`frontend/.env.local` is git-ignored. The demo password is the seed password from `backend/.env`
(`DEMO_PASSWORD`); never commit it.

## Scripts

| script | what |
|---|---|
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | `lint:logical` + `typecheck` + `vite build` |
| `npm run build:demo` | the same in `--mode demo`: the checkout's decline switch is available (needed by the write suites) |
| `npm run preview` | serves `dist/` (what every Playwright suite runs against) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | unit tests (Vitest, jsdom): token contrast in both themes, ProductArt/StoreMark, money/date formatting in both locales, api.ts errors + Server-Timing parsing, session bootstrap, safe `next`, checkout key/lock/retry, health samples |
| `npm run lint:logical` | fails on physical `ml-/mr-/pl-/pr-/left-/right-/text-left/border-l/rounded-r…` in `src/` (RTL guard) |
| `npm run screens` | the F0 shell grid (API mocked) + contact sheets |

### Playwright projects (`npx playwright test --project=<name>`)

| project | writes? | what |
|---|---|---|
| `screens` | no (API mocked) | empty shells, en/ar × light/dark × 390/1440 |
| `home`, `browse` | no | home, store, product, search: screenshots + `evidence/frontend/timings-f1.md` |
| `f2` | no | sign-in, register, cart, orders, account (GET only) |
| `f3` | no | merchant pages for store 201 and store 1 + `timings-f3.md` |
| `f4` | no | admin pages, health polling + live violation counter, HUD vs backend log, `timings-f4.md` |
| `checkout-201` | **store 201** | real checkout (409, decline, success, replay); keeps one order |
| `merchant-201` | **store 201** | merchant fulfils the kept order |
| `merchant-edits-201` | **store 201** | +10, price, visibility, new product; then restored |
| `journey-201` | **store 201** | keyboard-only purchase (LTR) → fulfil → decline (RTL) → restore with `assertGapFree` |

After the screenshot and timing suites: `node e2e/report-grid.mjs` builds the one-page screen grid for the report
(`evidence/frontend/screenshots/report-grid.png`), and `node e2e/timings-summary.mjs` gathers every page into
`evidence/frontend/timings.md`. Playwright's `test-results/` folder is deleted after every run (`e2e/teardown.ts`):
on a failure it holds `error-context.md` files whose page snapshot includes the values typed into inputs.

Write suites run only on purpose, after `npm run build:demo`, and only touch the demo store (id 201). They snapshot
the store first (`backend/scripts/demo-snapshot.ts`) and restore it at the end.

## Architecture

```
 browser ──────────────────────────────────────────────────────────────────────────────────────────┐
                                                                                                   │
  routes (src/router.tsx, every page lazy)          api modules (src/api/*)        backend (/api)  │
  ──────────────────────────────────────────        ─────────────────────────      ─────────────── │
  /  /s/:slug  /s/:slug/p/:id  /search  ─────────►  catalog.ts  events.ts  ──┐                     │
  /login  /register  ────────────────────────────►  auth.ts                  │                     │
  /cart  ────────────────────────────────────────►  cart.ts                  │   Express + mysql2  │
  /checkout  /orders/success/:n  ────────────────►  checkout.ts              ├─► (souqly_app,      │
  /account  /account/orders[/:n]  ───────────────►  me.ts                    │    tenant from the  │
  /merchant  (area chunk: dashboard, products,  ─►  merchant.ts              │    JWT) + Redis     │
              orders, customers)                                             │    carts            │
  /admin     (area chunk: report, tenants,  ─────►  admin.ts                 │                     │
              stores, health)                                                │                     │
                                                    all of them call ────────┘                     │
                                                    src/lib/api.ts: one fetch wrapper (JWT, timeout,│
                                                    typed ApiError, Server-Timing → HUD timings)    │
 ──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Guards** (`src/routes/guards.tsx`): `/checkout` and `/account*` need a shopper; `/merchant` a merchant; `/admin`
  the admin. The tenant (store) always comes from the token, never from the URL.
- **Areas**: `src/areas/{merchant,admin}.tsx` are separate chunks with their own strings
  (`src/i18n/areas/*.json`, loaded with the area). Recharts is its own chunk on top. The first load is the shop
  only: 174 KB gzip of JS, budget 180.
- **State**: server state in TanStack Query (keys per module, `staleTime` 5 min for the catalog, 0 for the cart and
  health). The session token lives in memory and in `sessionStorage` (never `localStorage`); UI preferences
  (language, theme, HUD) in `localStorage`.
- **HUD** (`Shift+D`): the last 25 requests with db / app / total ms from `Server-Timing`, a target dot (1 s, 2 s for
  search, dashboards and admin) and the request id, which matches the backend log line.
- **Layout**: `src/lib` (api, format, timing, checkout flow) · `src/components/{ui,brand,layout,shop,cart,merchant,admin,hud,palette}` ·
  `src/pages/{shop,auth,merchant,admin,errors}` · `src/hooks` · `src/stores` · `e2e/` (Playwright).

## Design tokens

All colours are HSL triplets in CSS variables (`src/styles/index.css`), mapped to Tailwind with `@theme`; dark mode
is its own set (`.dark`), not an inversion. Every text/background pair is checked for WCAG AA by a unit test.

| token | light | dark | use |
|---|---|---|---|
| `--background` | `90 12% 93%` stone | `224 44% 10%` | page |
| `--foreground` | `223 44% 13%` ink | `90 12% 93%` | text |
| `--card` | `0 0% 100%` paper | `223 40% 14%` | cards, tables |
| `--primary` | `218 70% 38%` glass blue | `220 82% 65%` | actions, links, active nav |
| `--accent` / `--ring` | `40 82% 50%` saffron | `40 88% 59%` | badges, focus ring |
| `--destructive` | `3 62% 44%` tatreez red | `4 70% 62%` | errors, sold out |
| `--success` | `152 58% 26%` | `152 50% 52%` | paid, healthy |
| `--muted` / `--muted-foreground` | `90 10% 89%` / `220 17% 35%` | `223 34% 17%` / `222 17% 69%` | quiet surfaces / secondary text |
| `--sidebar*` | ink sidebar | ink sidebar | merchant/admin navigation |
| `--admin` | saffron | saffron | admin accent bar and badges |
| `--viz-1…5` | `#257de0 #f47230 #00b894 #f2a600 #ee7fac` | `#338ced #e76624 #00a888 #d28e05 #e24d8b` | chart series (validated for colour-blind separation) |

- **Type**: IBM Plex Sans / Plex Sans Arabic for text, Plex Sans Condensed for display; self-hosted woff2 subsets,
  only Latin 400 preloaded.
- **Radii**: `--radius-control` 10px (inputs, buttons), `--radius-card` 16px, `--radius-store` 18px (panels),
  `--radius-door` 84px (store doors).
- **Direction**: logical properties only (`ms-`, `pe-`, `start-`, `text-start`…), enforced by `lint:logical`.
  Charts stay LTR inside and are mirrored by hand. `bidi-trunc` on `<bdi dir="auto">` cuts a name at its own end in
  both scripts.
- **Motion**: only the home arcade and answers to what the user does (sheets, menus, the cart badge, the order-placed
  check). Loading states are static. `prefers-reduced-motion` stops all of it (`src/styles/index.css`).
- **Focus**: every focusable element shows a 2px saffron `:focus-visible` outline.
