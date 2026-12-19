# F2 page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-19T01:53:53.827Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Signed-in pages use the demo shopper of store 201 with its real data (the kept order of the checkout-201 run, 4 recently viewed products, an empty cart). The checkout itself: evidence/frontend/checkout-201/report.md.

- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (what the DB Insight HUD shows).
- **db ms** = `Server-Timing: db` of that call. **content ms** = navigation start → real content on screen.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| login (store picker: every store page) | `/login?store=souqly-demo-store` | 280.7 | 279.7 | 211 | 1000 | met |
|  | calls (last load, server ms): `/stores` 280.7 · `/stores?cursor=24` 248.5 · `/stores?cursor=48` 236.0 · `/stores?cursor=72` 237.8 · `/stores?cursor=96` 226.3 · `/stores?cursor=120` 220.8 · `/stores?cursor=144` 210.5 · `/stores?cursor=168` 207.5 · `/stores?cursor=192` 199.3 | | | | | |
| register | `/register?store=souqly-demo-store` | 278.6 | 278.0 | 119 | 1000 | met |
|  | calls (last load, server ms): `/stores` 277.5 · `/stores?cursor=24` 250.9 · `/stores?cursor=48` 235.0 · `/stores?cursor=72` 222.6 · `/stores?cursor=96` 210.0 · `/stores?cursor=120` 271.4 · `/stores?cursor=144` 219.3 · `/stores?cursor=168` 276.6 · `/stores?cursor=192` 201.2 | | | | | |
| cart (shopper) | `/cart` | 101.0 | 100.0 | 311 | 1000 | met |
|  | calls (last load, server ms): `/cart` 2.7 · `/auth/me` 99.9 | | | | | |
| my orders | `/account/orders` | 100.8 | 99.5 | 309 | 1000 | met |
|  | calls (last load, server ms): `/cart` 2.9 · `/auth/me` 99.5 · `/me/orders` 99.6 | | | | | |
| order detail | `/account/orders/S201-00000001` | 201.4 | 200.2 | 99 | 1000 | met |
|  | calls (last load, server ms): `/cart` 3.1 · `/auth/me` 102.8 · `/me/orders/S201-00000001` 216.0 | | | | | |
| success (GET fallback) | `/orders/success/S201-00000001` | 200.9 | 199.6 | 100 | 1000 | met |
|  | calls (last load, server ms): `/cart` 3.1 · `/auth/me` 100.3 · `/me/orders/S201-00000001` 198.6 | | | | | |
| account + recently viewed | `/account` | 202.6 | 200.6 | 453 | 1000 | met |
|  | calls (last load, server ms): `/cart` 2.4 · `/auth/me` 100.8 · `/me/recently-viewed` 202.9 | | | | | |
