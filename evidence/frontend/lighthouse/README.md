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

Why mobile Performance stays under 90: the LCP breakdown is 13% TTFB and 87% render delay, with no image to load.
The page is rendered on the client, so nothing paints until the 168 KB (gzip) entry script has been downloaded at
the simulated 1.6 Mbit/s and run on the slowed CPU. TBT (110–120 ms) and CLS are already in the green. Things tried
and measured: inlining the CSS (+2, within run-to-run noise) and preloading the route chunk from index.html (no
change). Both were left out. What would move it: server-rendered or prerendered HTML for the landing pages, or a
much smaller entry chunk. Both are architecture changes, not polish.

Fixed during this pass (they were findings in the first run):
- `heading-order` on the store page: an sr-only `h2` ("Products") between the store `h1` and the product tiles' `h3`.
- `label-content-name-mismatch`: the header logo link was named "Home" while it shows "Souqly". Its name is now
  "Souqly, Home" (WCAG 2.5.3, the name starts with the visible text).
- `robots-txt`: preview answered `/robots.txt` with the SPA's index.html; `public/robots.txt` now exists.

Left as is: `uses-text-compression` is the API's JSON (the backend sends it uncompressed; about 11 KB on the home
page). `unused-javascript` (~70 KB) is router, query and Radix code used by later pages.
