# F3 merchant page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-18T22:19:50.681Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Store 201 = the demo store (one real order); store 1 = the store with the most buyers (30,073 active customers in its window).

- **server ms** = `Server-Timing: total` of the page's main call (dashboard: `/merchant/dashboard`; the funnel is a second request with its own skeleton, listed below); other pages: the slowest call.
- **content ms** = navigation start → the page's data on screen (dashboard: after the funnel too).

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| dashboard (store 201) | `/merchant` | 204.9 | 203.0 | 447 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 100.1 · `/merchant/dashboard/funnel` 202.2 · `/merchant/dashboard` 207.8 | | | | | |
| dashboard (store 1) | `/merchant` | 599.0 | 596.9 | 492 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 102.3 · `/merchant/dashboard/funnel` 280.6 · `/merchant/dashboard` 599.0 | | | | | |
| products (store 201) | `/merchant/products` | 101.2 | 99.7 | 338 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 100.9 · `/merchant/products` 100.7 | | | | | |
| products (store 1) | `/merchant/products` | 145.4 | 143.8 | 355 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 101.3 · `/merchant/products` 148.3 · `/merchant/products?cursor=2494` 104.0 | | | | | |
| orders (store 201) | `/merchant/orders` | 102.3 | 100.3 | 328 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 102.3 · `/merchant/orders` 100.7 | | | | | |
| orders (store 1) | `/merchant/orders` | 103.2 | 101.4 | 326 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 101.1 · `/merchant/orders` 101.0 · `/merchant/orders?cursor=5999542` 102.3 | | | | | |
| customers (store 1) | `/merchant/customers` | 102.2 | 100.5 | 332 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 100.7 · `/merchant/customers` 100.9 | | | | | |

## Dashboard blocks (the ms badge of each card), medians

| store | kpis | active customers | daily sales | top products | payment mix | low stock | funnel (own request) |
|---|---|---|---|---|---|---|---|
| dashboard (store 201) | 100.7 | 101.1 | 101.2 | 102.6 | 102.5 | 102.6 | 100.0 |
| dashboard (store 1) | 143.1 | 214.6 | 142.1 | 497.6 | 286.4 | 119.3 | 176.6 |
