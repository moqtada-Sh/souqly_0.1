# F1 page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-18T20:42:48.239Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).

- **server ms** = the slowest API call of the page, from its `Server-Timing: total` header (the number the DB Insight HUD shows). The page calls run in parallel, so this is what the page waits for.
- **db ms** = `Server-Timing: db` of that slowest call.
- **content ms** = from navigation start to the real content on screen (client side, includes the tunnel, JS and render).
- **target** = grading sheet (store pages 1 s, search 2 s), compared with the server time like the HUD dot.

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| home | `/` | 280.7 | 280.0 | 503 | 1000 | met |
|  | calls (last load, server ms): `/stores` 300.0 · `/stores/doyle-ltd-shop-2/products?page=1` 210.3 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?page=1` 212.9 | | | | | |
| store | `/s/rodriguez-figueroa-and-sanchez-market-1` | 208.1 | 207.6 | 437 | 1000 | met |
|  | calls (last load, server ms): `/stores/rodriguez-figueroa-and-sanchez-market-1` 102.4 · `/stores/rodriguez-figueroa-and-sanchez-market-1/categories` 211.8 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?page=1` 213.5 | | | | | |
| product | `/s/rodriguez-figueroa-and-sanchez-market-1/p/523` | 284.6 | 284.0 | 433 | 1000 | met |
|  | calls (last load, server ms): `/stores/rodriguez-figueroa-and-sanchez-market-1` 100.2 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products/523` 205.4 · `/stores/rodriguez-figueroa-and-sanchez-market-1/products?category=Electronics` 209.7 | | | | | |
| search | `/search?q=lamp` | 252.4 | 251.8 | 434 | 2000 | met |
|  | calls (last load, server ms): `/search?q=lamp` 251.9 | | | | | |
