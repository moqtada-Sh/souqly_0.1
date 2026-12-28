# F2 page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-28T04:31:58.368Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Signed-in pages use the demo shopper of store 201 with its real data (the kept order of the checkout-201 run, 4 recently viewed products, an empty cart). The checkout itself: evidence/frontend/checkout-201/report.md.

- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (what the DB Insight HUD shows).
- **db ms** = `Server-Timing: db` of that call. **content ms** = navigation start → real content on screen.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| login (store picker: every store page) | `/login?store=souqly-demo-store` | 293.7 | 291.6 | 110 | 1000 | met |
|  | calls (last load, server ms): `/stores` 291.7 · `/stores?cursor=24` 253.6 · `/stores?cursor=48` 230.5 · `/stores?cursor=72` 234.5 · `/stores?cursor=96` 228.3 · `/stores?cursor=120` 227.9 · `/stores?cursor=144` 213.9 · `/stores?cursor=168` 213.7 · `/stores?cursor=192` 202.9 | | | | | |
| register | `/register?store=souqly-demo-store` | 290.2 | 289.1 | 108 | 1000 | met |
|  | calls (last load, server ms): `/stores` 344.0 · `/stores?cursor=24` 244.2 · `/stores?cursor=48` 226.4 · `/stores?cursor=72` 240.7 · `/stores?cursor=96` 217.4 · `/stores?cursor=120` 214.9 · `/stores?cursor=144` 220.3 · `/stores?cursor=168` 205.1 · `/stores?cursor=192` 200.7 | | | | | |
| cart (shopper) | `/cart` | 100.1 | 99.0 | 302 | 1000 | met |
|  | calls (last load, server ms): `/cart` 2.9 · `/auth/me` 100.1 | | | | | |
| my orders | `/account/orders` | 100.1 | 98.3 | 205 | 1000 | met |
|  | calls (last load, server ms): `/cart` 3.5 · `/me/orders` 98.3 · `/auth/me` 100.1 | | | | | |
| order detail | `/account/orders/S201-00000001` | 200.0 | 198.5 | 99 | 1000 | met |
|  | calls (last load, server ms): `/cart` 103.0 · `/auth/me` 198.9 · `/me/orders/S201-00000001` 297.8 | | | | | |
| success (GET fallback) | `/orders/success/S201-00000001` | 201.9 | 200.7 | 101 | 1000 | met |
|  | calls (last load, server ms): `/cart` 2.4 · `/auth/me` 101.7 · `/me/orders/S201-00000001` 207.0 | | | | | |
| account + recently viewed | `/account` | 201.4 | 199.9 | 463 | 1000 | met |
|  | calls (last load, server ms): `/cart` 3.6 · `/auth/me` 101.1 · `/me/recently-viewed` 204.5 | | | | | |
