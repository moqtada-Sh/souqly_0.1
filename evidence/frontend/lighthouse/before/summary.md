# Lighthouse before (2026-12-28T03:35Z)

Production build (vite preview), real API through the tunnel. Lighthouse 12; mobile = default (simulated slow 4G, 4x CPU), desktop = --preset=desktop. One run per page.

| Form | Page | Performance | Accessibility | Best practices | FCP | LCP | TBT | CLS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| mobile | home | 83 | 100 | 100 | 3.1 s | 3.5 s | 130 ms | 0.001 |
| mobile | store | 86 | 100 | 100 | 2.8 s | 3.5 s | 50 ms | 0.003 |
| mobile | product | 86 | 100 | 100 | 2.8 s | 3.5 s | 60 ms | 0 |
| mobile | search | 87 | 100 | 100 | 2.8 s | 3.4 s | 80 ms | 0.009 |
| mobile | login | 85 | 100 | 100 | 3.0 s | 3.5 s | 40 ms | 0.018 |
| mobile | cart | 86 | 100 | 100 | 3.0 s | 3.4 s | 20 ms | 0.002 |
| desktop | home | 99 | 100 | 100 | 0.7 s | 0.8 s | 0 ms | 0.001 |
| desktop | store | 99 | 100 | 100 | 0.6 s | 0.8 s | 0 ms | 0.002 |
| desktop | product | 99 | 100 | 100 | 0.6 s | 0.8 s | 0 ms | 0.046 |
| desktop | search | 100 | 98 | 100 | 0.6 s | 0.7 s | 0 ms | 0.002 |
| desktop | login | 99 | 100 | 100 | 0.7 s | 0.8 s | 0 ms | 0.003 |
| desktop | cart | 100 | 100 | 100 | 0.6 s | 0.7 s | 0 ms | 0.001 |
