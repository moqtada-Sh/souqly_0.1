# Lighthouse mid (2026-12-28T03:41Z)

Production build (vite preview), real API through the tunnel. Lighthouse 12; mobile = default (simulated slow 4G, 4x CPU), desktop = --preset=desktop. One run per page.

| Form | Page | Performance | Accessibility | Best practices | FCP | LCP | TBT | CLS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| mobile | home | 90 | 100 | 100 | 2.6 s | 3.0 s | 110 ms | 0.001 |
| mobile | store | 90 | 100 | 100 | 2.4 s | 3.1 s | 50 ms | 0.053 |
| mobile | product | 89 | 100 | 100 | 2.4 s | 3.3 s | 50 ms | 0 |
| mobile | search | 92 | 100 | 100 | 2.4 s | 2.9 s | 30 ms | 0.009 |
| mobile | login | 90 | 100 | 100 | 2.6 s | 3.0 s | 70 ms | 0.018 |
| mobile | cart | 92 | 100 | 100 | 2.6 s | 2.9 s | 10 ms | 0.002 |
| desktop | home | 100 | 100 | 100 | 0.6 s | 0.6 s | 0 ms | 0.001 |
| desktop | store | 100 | 100 | 100 | 0.6 s | 0.7 s | 0 ms | 0.002 |
| desktop | product | 99 | 100 | 100 | 0.5 s | 0.7 s | 0 ms | 0.046 |
| desktop | search | 100 | 98 | 100 | 0.5 s | 0.6 s | 0 ms | 0.002 |
| desktop | login | 100 | 100 | 100 | 0.5 s | 0.6 s | 0 ms | 0.003 |
| desktop | cart | 100 | 100 | 100 | 0.6 s | 0.6 s | 0 ms | 0.001 |
