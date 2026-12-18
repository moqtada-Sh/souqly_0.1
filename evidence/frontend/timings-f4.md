# F4 admin page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-18T22:20:35.612Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).

- **server ms** = `Server-Timing: total` of the page's admin call (the first poll on the health page).
- **content ms** = navigation start → the page's data on screen.
- Targets from the spec §6: GMV report < 2 s, tenants / stores / health < 1 s.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| GMV report (ILS, 44 stores) | `/admin` | 624.0 | 622.8 | 971 | 2000 | met |
| GMV report (EUR, 35 stores) | `/admin?currency=EUR` | 407.1 | 405.5 | 954 | 2000 | met |
| GMV report (INR, 2 stores) | `/admin?currency=INR` | 231.8 | 230.0 | 482 | 2000 | met |
| tenants | `/admin/tenants` | 101.6 | 100.3 | 331 | 1000 | met |
| stores | `/admin/stores` | 100.4 | 99.0 | 336 | 1000 | met |
| health | `/admin/health` | 104.5 | 98.1 | 340 | 1000 | met |
