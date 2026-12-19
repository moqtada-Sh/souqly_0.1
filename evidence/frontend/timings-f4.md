# F4 admin page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-19T01:56:37.518Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).

- **server ms** = `Server-Timing: total` of the page's admin call (the first poll on the health page).
- **content ms** = navigation start → the page's data on screen.
- Targets from the spec §6: GMV report < 2 s, tenants / stores / health < 1 s.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| GMV report (ILS, 44 stores) | `/admin` | 615.1 | 612.5 | 987 | 2000 | met |
| GMV report (EUR, 35 stores) | `/admin?currency=EUR` | 397.0 | 395.6 | 954 | 2000 | met |
| GMV report (INR, 2 stores) | `/admin?currency=INR` | 228.0 | 226.6 | 459 | 2000 | met |
| tenants | `/admin/tenants` | 104.3 | 103.0 | 332 | 1000 | met |
| stores | `/admin/stores` | 104.5 | 101.0 | 327 | 1000 | met |
| health | `/admin/health` | 103.0 | 98.6 | 322 | 1000 | met |
