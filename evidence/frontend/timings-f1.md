# F1 page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-19T01:55:31.573Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).

- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (the number the DB Insight HUD shows). The page calls run in parallel, so this is what the page waits for.
- **db ms** = `Server-Timing: db` of that slowest call.
- **content ms** = from navigation start to the real content on screen (client side, includes the tunnel, JS and render).
- **target** = grading sheet (store pages 1 s, search 2 s), compared with the server time like the HUD dot.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| home | `/` | 282.9 | 281.9 | 508 | 1000 | met |
|  | calls (last load, server ms): `/stores` 282.9 · `/stores/doyle-ltd-shop-2/products?page=1` 199.4 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?page=1` 205.9 | | | | | |
| store | `/s/rodriguez-figueroa-and-sanchez-market-1` | 205.6 | 205.2 | 441 | 1000 | met |
|  | calls (last load, server ms): `/stores/rodriguez-figueroa-and-sanchez-market-1` 100.8 · `/stores/rodriguez-figueroa-and-sanchez-market-1/categories` 206.6 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?page=1` 203.6 | | | | | |
| product | `/s/rodriguez-figueroa-and-sanchez-market-1/p/523` | 207.9 | 207.1 | 329 | 1000 | met |
|  | calls (last load, server ms): `/stores/rodriguez-figueroa-and-sanchez-market-1` 98.9 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products/523` 200.7 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?category=Electronics` 207.9 | | | | | |
| search | `/search?q=lamp` | 251.1 | 250.4 | 432 | 2000 | met |
|  | calls (last load, server ms): `/search?q=lamp` 240.2 | | | | | |
