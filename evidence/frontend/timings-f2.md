# F2 page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-18T21:20:38.077Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Signed-in pages use the demo shopper of store 201 with its real data (the kept order of the checkout-201 run, 4 recently viewed products, an empty cart). The checkout itself: evidence/frontend/checkout-201/report.md.

- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (what the DB Insight HUD shows).
- **db ms** = `Server-Timing: db` of that call. **content ms** = navigation start → real content on screen.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| login (store picker: every store page) | `/login?store=souqly-demo-store` | 281.5 | 280.7 | 129 | 1000 | met |
|  | calls (last load, server ms): `/stores` 268.0 · `/stores?cursor=24` 248.6 · `/stores?cursor=48` 237.5 · `/stores?cursor=72` 230.6 · `/stores?cursor=96` 226.2 · `/stores?cursor=120` 220.3 · `/stores?cursor=144` 214.5 · `/stores?cursor=168` 217.0 · `/stores?cursor=192` 212.1 | | | | | |
| register | `/register?store=souqly-demo-store` | 273.4 | 272.6 | 131 | 1000 | met |
|  | calls (last load, server ms): `/stores` 282.1 · `/stores?cursor=24` 250.9 · `/stores?cursor=48` 241.5 · `/stores?cursor=72` 234.5 · `/stores?cursor=96` 222.7 · `/stores?cursor=120` 227.8 · `/stores?cursor=144` 217.1 · `/stores?cursor=168` 212.0 · `/stores?cursor=192` 204.9 | | | | | |
| cart (shopper) | `/cart` | 102.2 | 100.2 | 239 | 1000 | met |
|  | calls (last load, server ms): `/cart` 4.4 · `/auth/me` 102.2 | | | | | |
| my orders | `/account/orders` | 102.1 | 101.2 | 345 | 1000 | met |
|  | calls (last load, server ms): `/cart` 4.9 · `/auth/me` 101.9 · `/me/orders` 102.1 | | | | | |
| order detail | `/account/orders/S201-00000001` | 202.9 | 201.2 | 111 | 1000 | met |
|  | calls (last load, server ms): `/cart` 4.7 · `/auth/me` 102.1 · `/me/orders/S201-00000001` 201.4 | | | | | |
| success (GET fallback) | `/orders/success/S201-00000001` | 204.3 | 201.3 | 123 | 1000 | met |
|  | calls (last load, server ms): `/cart` 4.7 · `/auth/me` 103.7 · `/me/orders/S201-00000001` 205.6 | | | | | |
| account + recently viewed | `/account` | 205.1 | 203.0 | 951 | 1000 | met |
|  | calls (last load, server ms): `/cart` 2.6 · `/auth/me` 100.9 · `/me/recently-viewed` 205.1 | | | | | |
