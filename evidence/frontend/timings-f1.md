# F1 page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-28T04:13:02.823Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).

- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (the number the DB Insight HUD shows). The page calls run in parallel, so this is what the page waits for.
- **db ms** = `Server-Timing: db` of that slowest call.
- **content ms** = from navigation start to the real content on screen (client side, includes the tunnel, JS and render).
- **target** = grading sheet (store pages 1 s, search 2 s), compared with the server time like the HUD dot.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| home | `/` | 294.4 | 293.5 | 621 | 1000 | met |
|  | calls (last load, server ms): `/stores` 268.5 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?page=1` 201.7 · `/stores/doyle-ltd-shop-2/products?page=1` 203.5 | | | | | |
| store | `/s/rodriguez-figueroa-and-sanchez-market-1` | 206.7 | 206.0 | 452 | 1000 | met |
|  | calls (last load, server ms): `/stores/rodriguez-figueroa-and-sanchez-market-1` 98.3 · `/stores/rodriguez-figueroa-and-sanchez-market-1/categories` 206.1 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?page=1` 205.9 | | | | | |
| product | `/s/rodriguez-figueroa-and-sanchez-market-1/p/523` | 205.5 | 204.3 | 341 | 1000 | met |
|  | calls (last load, server ms): `/stores/rodriguez-figueroa-and-sanchez-market-1` 98.3 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products/523` 198.1 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?category=Electronics` 204.9 | | | | | |
| search | `/search?q=lamp` | 211.8 | 198.7 | 407 | 2000 | met |
|  | calls (last load, server ms): `/search?q=lamp` 208.0 | | | | | |
