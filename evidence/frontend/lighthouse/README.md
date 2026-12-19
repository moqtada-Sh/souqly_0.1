# Lighthouse — production build on vite preview (19 Dec 2026)

`npm run build` (not the demo build) served by `vite preview` on :4173, API proxied to the backend on the dev
machine (MySQL through the SSH tunnel). Lighthouse 12.8.2, headless Chrome, one run per page and form factor.
Reports: `<page>-<form factor>.report.html` / `.json` in this folder.

```bash
export CHROME_PATH="/c/Program Files/Google/Chrome/Application/chrome.exe"
npx -y lighthouse@12.8.2 http://localhost:4173/ --chrome-flags="--headless=new" \
  --only-categories=performance,accessibility,best-practices,seo --output=html --output=json \
  --output-path=evidence/frontend/lighthouse/home-mobile            # add --preset=desktop for desktop
```

| page | form factor | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|---|
| `/` | desktop | **99** | **100** | **100** | 100 | 0.7 s | 0.8 s | 0 ms | 0.001 |
| `/` | mobile (default) | 84 | **100** | **100** | 100 | 3.1 s | 3.5 s | 110 ms | 0.001 |
| `/s/souqly-demo-store` | desktop | **100** | **100** | **100** | 100 | 0.6 s | 0.7 s | 0 ms | 0.002 |
| `/s/souqly-demo-store` | mobile (default) | 88 | **100** | **100** | 100 | 2.3 s | 3.4 s | 120 ms | 0.053 |

Targets: Performance ≥ 90, Accessibility ≥ 95, Best practices ≥ 95. Met on desktop. On the mobile profile
(simulated slow 4G and a 4× slower CPU) Accessibility and Best practices are met; Performance is 84 / 88.

## Mobile Performance 84 / 88: accepted trade-off (decided 19 Dec 2026)

Souqly is a client-rendered SPA (CSR), which the spec asks for (lazy routes, live API data, HUD). On the mobile
profile this puts a floor under first paint:
- The LCP breakdown is 13% TTFB and 87% render delay, with no image to wait for.
- Nothing paints until the 168 KB (gzip) entry script has downloaded at the simulated 1.6 Mbit/s and run on the
  slowed CPU.
- The parts the app controls are already green: TBT 110–120 ms, CLS ≤ 0.053, Accessibility 100, Best practices 100.
- On desktop the same build scores 99/100.

Tried and measured, then left out:
- inlining the CSS: +2, within run-to-run noise;
- preloading the route chunk from index.html: no change.

The fix that would work is server-side or prerendered HTML for the landing pages. That changes the architecture and
is out of scope for this project.

What is graded is the response time of the pages, and every page is within its target: 24 / 24 in
`evidence/frontend/timings.md` (server time from `Server-Timing`, medians of 5 loads).

Fixed during this pass (they were findings in the first run):
- `heading-order` on the store page: an sr-only `h2` ("Products") between the store `h1` and the product tiles' `h3`.
- `label-content-name-mismatch`: the header logo link was named "Home" while it shows "Souqly". Its name is now
  "Souqly, Home" (WCAG 2.5.3, the name starts with the visible text).
- `robots-txt`: preview answered `/robots.txt` with the SPA's index.html; `public/robots.txt` now exists.

After these reports: `uses-text-compression` (the API's JSON) is fixed by gzip in the backend
(`evidence/backend/compression_2026-12-19.md`, /api/stores 9,335 → 2,471 bytes).
`unused-javascript` (~70 KB) is router, query and Radix code used by later pages.
