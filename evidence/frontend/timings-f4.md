# F4 admin page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-28T04:33:10.638Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).

- **server ms** = `Server-Timing: total` of the page's admin call (the first poll on the health page).
- **content ms** = navigation start → the page's data on screen.
- Targets from the spec §6: GMV report < 2 s, tenants / stores / health < 1 s.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| GMV report (ILS, 44 stores) | `/admin` | 833.6 | 831.6 | 1466 | 2000 | met |
| GMV report (EUR, 35 stores) | `/admin?currency=EUR` | 606.6 | 605.0 | 956 | 2000 | met |
| GMV report (INR, 2 stores) | `/admin?currency=INR` | 429.1 | 427.5 | 943 | 2000 | met |
| tenants | `/admin/tenants` | 100.5 | 99.4 | 340 | 1000 | met |
| stores | `/admin/stores` | 101.2 | 99.0 | 320 | 1000 | met |
| health | `/admin/health` | 106.2 | 98.6 | 316 | 1000 | met |
