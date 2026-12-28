# F3 merchant page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-28T04:30:01.775Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Store 201 = the demo store (one real order); store 1 = the store with the most buyers (30,073 active customers in its window).

- **server ms** = `Server-Timing: total` of the page's main call (dashboard: `/merchant/dashboard`; the funnel is a second request with its own skeleton, listed below); other pages: the slowest call.
- **content ms** = navigation start → the page's data on screen (dashboard: after the funnel too).

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| dashboard (store 201) | `/merchant` | 203.6 | 202.8 | 434 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 99.8 · `/merchant/dashboard/funnel` 204.5 · `/merchant/dashboard` 208.2 | | | | | |
| dashboard (store 1) | `/merchant` | 603.6 | 601.7 | 455 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 100.0 · `/merchant/dashboard/funnel` 282.3 · `/merchant/dashboard` 613.0 | | | | | |
| products (store 201) | `/merchant/products` | 100.8 | 99.8 | 307 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 99.8 · `/merchant/products` 100.0 | | | | | |
| products (store 1) | `/merchant/products` | 147.4 | 146.1 | 324 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 99.7 · `/merchant/products` 150.2 · `/merchant/products?cursor=2494` 100.2 | | | | | |
| orders (store 201) | `/merchant/orders` | 101.6 | 100.4 | 316 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 201.4 · `/merchant/orders` 201.6 | | | | | |
| orders (store 1) | `/merchant/orders` | 101.9 | 100.6 | 290 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 100.0 · `/merchant/orders` 99.9 · `/merchant/orders?cursor=5999542` 100.3 | | | | | |
| customers (store 1) | `/merchant/customers` | 102.4 | 100.9 | 311 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 102.4 · `/merchant/customers` 102.4 | | | | | |

## Dashboard blocks (the ms badge of each card), medians

| store | kpis | active customers | daily sales | top products | payment mix | low stock | funnel (own request) |
|---|---|---|---|---|---|---|---|
| dashboard (store 201) | 99.6 | 99.8 | 101.7 | 102.7 | 101.2 | 103.7 | 99.8 |
| dashboard (store 1) | 138.2 | 205.6 | 140.9 | 501.8 | 285.6 | 115.2 | 173.5 |
