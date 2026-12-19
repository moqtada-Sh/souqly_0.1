# F3 merchant page timings (read-only, real API through the vite preview proxy)

Measured 2026-12-19T01:56:14.628Z · 5 full loads per page, medians · production build (`vite preview`) · backend on the dev machine, MySQL through the SSH tunnel (≈100 ms RTT per DB round trip is inside these numbers).
Store 201 = the demo store (one real order); store 1 = the store with the most buyers (30,073 active customers in its window).

- **server ms** = `Server-Timing: total` of the page's main call (dashboard: `/merchant/dashboard`; the funnel is a second request with its own skeleton, listed below); other pages: the slowest call.
- **content ms** = navigation start → the page's data on screen (dashboard: after the funnel too).

| page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|
| dashboard (store 201) | `/merchant` | 202.6 | 201.4 | 481 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 99.6 · `/merchant/dashboard/funnel` 195.5 · `/merchant/dashboard` 198.2 | | | | | |
| dashboard (store 1) | `/merchant` | 595.5 | 594.0 | 453 | 2000 | met |
|  | calls (last load, server ms): `/auth/me` 98.6 · `/merchant/dashboard/funnel` 269.6 · `/merchant/dashboard` 605.3 | | | | | |
| products (store 201) | `/merchant/products` | 103.1 | 101.8 | 325 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 101.8 · `/merchant/products` 105.5 | | | | | |
| products (store 1) | `/merchant/products` | 142.4 | 141.6 | 330 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 101.4 · `/merchant/products` 148.3 · `/merchant/products?cursor=2494` 101.0 | | | | | |
| orders (store 201) | `/merchant/orders` | 101.9 | 100.7 | 305 | 1000 | met |
|  | calls (last load, server ms): `/merchant/orders` 98.8 · `/auth/me` 100.9 | | | | | |
| orders (store 1) | `/merchant/orders` | 102.4 | 101.2 | 314 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 100.0 · `/merchant/orders` 99.4 · `/merchant/orders?cursor=5999542` 101.8 | | | | | |
| customers (store 1) | `/merchant/customers` | 103.0 | 101.7 | 336 | 1000 | met |
|  | calls (last load, server ms): `/auth/me` 100.7 · `/merchant/customers` 100.4 | | | | | |

## Dashboard blocks (the ms badge of each card), medians

| store | kpis | active customers | daily sales | top products | payment mix | low stock | funnel (own request) |
|---|---|---|---|---|---|---|---|
| dashboard (store 201) | 98.8 | 98.8 | 100.0 | 100.0 | 100.1 | 100.1 | 97.8 |
| dashboard (store 1) | 133.9 | 210.2 | 159.2 | 495.8 | 272.0 | 110.0 | 170.4 |
