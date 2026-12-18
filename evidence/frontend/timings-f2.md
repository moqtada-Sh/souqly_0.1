# F2 page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-18T21:08:02.629Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Signed-in pages use the demo shopper of store 201 (empty cart, no orders yet), so they show their empty states; the filled screenshots are mocked and not timed.

- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (what the DB Insight HUD shows).
- **db ms** = `Server-Timing: db` of that call. **content ms** = navigation start → real content on screen.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| login (store picker: every store page) | `/login?store=souqly-demo-store` | 281.2 | 280.3 | 133 | 1000 | met |
|  | calls (last load, server ms): `/stores` 267.9 · `/stores?cursor=24` 259.7 · `/stores?cursor=48` 246.3 · `/stores?cursor=72` 218.9 · `/stores?cursor=96` 229.3 · `/stores?cursor=120` 223.0 · `/stores?cursor=144` 218.0 · `/stores?cursor=168` 213.6 · `/stores?cursor=192` 204.5 | | | | | |
| register | `/register?store=souqly-demo-store` | 283.0 | 281.0 | 142 | 1000 | met |
|  | calls (last load, server ms): `/stores` 267.9 · `/stores?cursor=24` 253.4 · `/stores?cursor=48` 251.7 · `/stores?cursor=72` 239.1 · `/stores?cursor=96` 228.4 · `/stores?cursor=120` 222.3 · `/stores?cursor=144` 218.5 · `/stores?cursor=168` 221.4 · `/stores?cursor=192` 210.5 | | | | | |
| cart (shopper) | `/cart` | 102.2 | 100.3 | 233 | 1000 | met |
|  | calls (last load, server ms): `/cart` 3.2 · `/auth/me` 101.3 | | | | | |
| my orders | `/account/orders` | 104.1 | 101.3 | 280 | 1000 | met |
|  | calls (last load, server ms): `/cart` 12.1 · `/auth/me` 103.2 · `/me/orders` 102.4 | | | | | |
| account + recently viewed | `/account` | 103.3 | 101.1 | 460 | 1000 | met |
|  | calls (last load, server ms): `/cart` 4.9 · `/auth/me` 101.9 · `/me/recently-viewed` 103.3 | | | | | |
