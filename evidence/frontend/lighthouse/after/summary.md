# Lighthouse after (2026-12-28T04:40Z)

Production build (vite preview), real API through the tunnel. Lighthouse 12; mobile = default (simulated slow 4G, 4x CPU), desktop = --preset=desktop. One run per page.

| Form | Page | Performance | Accessibility | Best practices | FCP | LCP | TBT | CLS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| mobile | home | 89 | 100 | 100 | 2.6 s | 3.2 s | 90 ms | 0.001 |
| mobile | store | 88 | 100 | 100 | 2.6 s | 3.3 s | 20 ms | 0.053 |
| mobile | product | 89 | 100 | 100 | 2.1 s | 3.4 s | 70 ms | 0 |
| mobile | search | 89 | 100 | 100 | 2.6 s | 3.2 s | 30 ms | 0.009 |
| mobile | login | 89 | 100 | 100 | 2.7 s | 3.2 s | 70 ms | 0.018 |
| mobile | cart | 90 | 100 | 100 | 2.6 s | 3.0 s | 20 ms | 0 |
| desktop | home | 99 | 100 | 100 | 0.6 s | 1.0 s | 0 ms | 0.001 |
| desktop | store | 100 | 100 | 100 | 0.5 s | 0.7 s | 0 ms | 0.002 |
| desktop | product | 99 | 100 | 100 | 0.6 s | 0.7 s | 0 ms | 0.046 |
| desktop | search | 100 | 100 | 100 | 0.6 s | 0.7 s | 0 ms | 0.002 |
| desktop | login | 100 | 100 | 100 | 0.6 s | 0.7 s | 0 ms | 0.003 |
| desktop | cart | 100 | 100 | 100 | 0.6 s | 0.7 s | 0 ms | 0 |

## Reading the after set

- Desktop: performance 99-100 on every page; accessibility and best practices 100 on every page, desktop and mobile
  (search was 98 in an earlier run: heading order, fixed by making each store group an h2).
- Mobile performance 88-90 (before: 83-87). The gate left is the simulated FCP, about 2.6 s on every page: Lighthouse's
  slow-4G model counts the main module (140 KB br) fetched before the first paint. Tried: loading the stylesheet without
  blocking paint (the boot bar carrying its own colours). The render-blocking warning went away but FCP did not move,
  so the change was reverted. The remaining lever is a smaller main bundle (moving the router shell and i18n out of
  it), which is a larger change than is safe this close to the deadline.
- Observed (unthrottled) mobile loads in the same runs: FCP 0.18-0.20 s, LCP 0.29-0.71 s (metrics audit of each JSON).
