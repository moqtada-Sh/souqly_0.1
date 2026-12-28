# Page timings — every page of the final build (F5)

Production build on `vite preview`, real API through its proxy, backend on the dev machine and MySQL through the SSH tunnel (about 100 ms per DB round trip is inside every number). Medians of 5 full loads per page. Measured: F1 2026-12-19T01:55:31.573Z · F2 2026-12-19T01:53:53.827Z · F3 2026-12-19T01:56:14.628Z · F4 2026-12-19T01:56:37.518Z.

- **server ms**: the slowest API call of the page, from its `Server-Timing: total` header (the number the DB Insight HUD shows). Dashboards: the main call.
- **db ms**: `Server-Timing: db` of that call. **content ms**: navigation start → the real content on screen (client side).
- **target**: the grading targets (spec §6), compared with the server time like the HUD dot.
- The per-call breakdown of every page is in the phase files: timings-f1.md … timings-f4.md.

**24 / 24 pages meet their target.**

| phase | area | page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|---|---|
| F1 | shop: browse | home | `/` | 282.9 | 281.9 | 508 | 1000 | met |
| F1 | shop: browse | store | `/s/rodriguez-figueroa-and-sanchez-market-1` | 205.6 | 205.2 | 441 | 1000 | met |
| F1 | shop: browse | product | `/s/rodriguez-figueroa-and-sanchez-market-1/p/523` | 207.9 | 207.1 | 329 | 1000 | met |
| F1 | shop: browse | search | `/search?q=lamp` | 251.1 | 250.4 | 432 | 2000 | met |
| F2 | shop: account and cart | login (store picker: every store page) | `/login?store=souqly-demo-store` | 280.7 | 279.7 | 211 | 1000 | met |
| F2 | shop: account and cart | register | `/register?store=souqly-demo-store` | 278.6 | 278.0 | 119 | 1000 | met |
| F2 | shop: account and cart | cart (shopper) | `/cart` | 101.0 | 100.0 | 311 | 1000 | met |
| F2 | shop: account and cart | my orders | `/account/orders` | 100.8 | 99.5 | 309 | 1000 | met |
| F2 | shop: account and cart | order detail | `/account/orders/S201-00000001` | 201.4 | 200.2 | 99 | 1000 | met |
| F2 | shop: account and cart | success (GET fallback) | `/orders/success/S201-00000001` | 200.9 | 199.6 | 100 | 1000 | met |
| F2 | shop: account and cart | account + recently viewed | `/account` | 202.6 | 200.6 | 453 | 1000 | met |
| F3 | merchant | dashboard (store 201) | `/merchant` | 202.6 | 201.4 | 481 | 2000 | met |
| F3 | merchant | dashboard (store 1) | `/merchant` | 595.5 | 594.0 | 453 | 2000 | met |
| F3 | merchant | products (store 201) | `/merchant/products` | 103.1 | 101.8 | 325 | 1000 | met |
| F3 | merchant | products (store 1) | `/merchant/products` | 142.4 | 141.6 | 330 | 1000 | met |
| F3 | merchant | orders (store 201) | `/merchant/orders` | 101.9 | 100.7 | 305 | 1000 | met |
| F3 | merchant | orders (store 1) | `/merchant/orders` | 102.4 | 101.2 | 314 | 1000 | met |
| F3 | merchant | customers (store 1) | `/merchant/customers` | 103.0 | 101.7 | 336 | 1000 | met |
| F4 | admin | GMV report (ILS, 44 stores) | `/admin` | 615.1 | 612.5 | 987 | 2000 | met |
| F4 | admin | GMV report (EUR, 35 stores) | `/admin?currency=EUR` | 397.0 | 395.6 | 954 | 2000 | met |
| F4 | admin | GMV report (INR, 2 stores) | `/admin?currency=INR` | 228.0 | 226.6 | 459 | 2000 | met |
| F4 | admin | tenants | `/admin/tenants` | 104.3 | 103.0 | 332 | 1000 | met |
| F4 | admin | stores | `/admin/stores` | 104.5 | 101.0 | 327 | 1000 | met |
| F4 | admin | health | `/admin/health` | 103.0 | 98.6 | 322 | 1000 | met |

## Admin GMV report after X2 (replica + GTID guard), 28 Dec 2026

The rows above were measured on 19 Dec, before X2, when the report read the primary directly. Since X2 the report reads the replica, after two extra round trips: reading the primary's `@@global.gtid_executed`, and `WAIT_FOR_EXECUTED_GTID_SET` on the replica (≈100 ms when it is already caught up). That is about **+200 ms**, the price of never showing data older than the primary. The statement itself takes the same time on both servers. API in process, warm, `Server-Timing: total`. Details and the cold call: `evidence/x2/gmv_report_after_x2_b8_2026-12-28.md`.

| phase | area | page | path | server ms | db ms | content ms | target ms | |
|---|---|---|---|---|---|---|---|---|
| after X2 (replica + GTID guard) | admin | GMV report (ILS, 44 stores) | `/admin` | 866.9 | — | — | 2000 | met |
| after X2 (replica + GTID guard) | admin | GMV report (EUR, 35 stores) | `/admin?currency=EUR` | 614.2 | — | — | 2000 | met |
| after X2 (replica + GTID guard) | admin | GMV report (INR, 2 stores) | `/admin?currency=INR` | 452.7 | — | — | 2000 | met |
| after X2, first call after API start (cold) | admin | GMV report (ILS, 44 stores) | `/admin` | 2519.2 | — | — | 2000 | **not met** |

db ms and content ms were not measured in this run (API in process, no browser).

## Writes (store 201, one run each: journey-201/report.md)

| step | call | status | server ms | db ms |
|---|---|---|---|---|
| shopper (keyboard, en) | `POST /checkout` | 201 | 504.5 | 497.6 |
| merchant201 | `PATCH /merchant/orders/6001875/status` | 200 | 497.5 | 495.6 |
| shopper (keyboard, ar) | `POST /checkout` | 402 | 408.9 | 404.7 |
