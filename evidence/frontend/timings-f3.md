# F3 merchant page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-18T21:46:08.617Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Store 201 = the demo store (one real order); store 1 = the store with the most buyers (30,073 active customers in its window).

- **server ms** = `Server-Timing: total` of the page's main call (dashboard: `/merchant/dashboard`; the funnel is a second request with its own skeleton, listed below); other pages: the slowest call.
- **content ms** = navigation start → the page's data on screen (dashboard: after the funnel too).

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| dashboard (store 201) | `/merchant` | 214.5 | 207.2 | 693 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 116.5 · `/merchant/dashboard` 228.7 · `/merchant/dashboard/funnel` 228.4 | | | | | |
| dashboard (store 1) | `/merchant` | 621.5 | 615.7 | 612 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 105.0 · `/merchant/dashboard/funnel` 277.8 · `/merchant/dashboard` 622.4 | | | | | |
| products (store 201) | `/merchant/products` | 103.4 | 100.9 | 431 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 104.7 · `/merchant/products` 104.2 | | | | | |
| products (store 1) | `/merchant/products` | 147.4 | 145.1 | 437 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 105.3 · `/merchant/products` 137.8 · `/merchant/products?cursor=2494` 101.6 | | | | | |
| orders (store 201) | `/merchant/orders` | 103.8 | 101.9 | 417 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 102.8 · `/merchant/orders` 102.8 | | | | | |
| orders (store 1) | `/merchant/orders` | 109.7 | 106.1 | 436 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 102.4 · `/merchant/orders` 103.9 · `/merchant/orders?cursor=5999542` 109.7 | | | | | |
| customers (store 1) | `/merchant/customers` | 111.7 | 106.7 | 456 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 106.0 · `/merchant/customers` 111.7 | | | | | |

## Dashboard blocks (the ms badge of each card), medians

| store | kpis | active customers | daily sales | top products | payment mix | low stock | funnel (own request) |
|---|---|---|---|---|---|---|---|
| dashboard (store 201) | 103.5 | 103.7 | 103.2 | 104.4 | 105.2 | 104.5 | 103.3 |
| dashboard (store 1) | 138.1 | 206.0 | 153.0 | 508.9 | 290.0 | 118.6 | 172.6 |
