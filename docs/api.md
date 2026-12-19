# Souqly API — contract for the frontend

Base URL (dev): `http://localhost:4000`. All endpoints are JSON. Business endpoints live under `/api`; ops
endpoints (`/health`, `/health/db`, `/health/redis`, `/metrics`) are at the root.

Status: all phases of the backend are live: auth, public catalog and search, the shopper's orders, cart, checkout,
merchant module and admin reports (phases 3–6).

## Conventions

- Request bodies are JSON (`Content-Type: application/json`, max 100 KB).
- Money is a **string** with 2 decimals (`"18.50"`), never a float. Dates are `"YYYY-MM-DD HH:MM:SS"` in UTC.
- Every response has an `X-Request-Id` header. Error bodies carry the same id, so quote it in bug reports.
- Every response also has `X-Response-Time: 212.4ms` and
  `Server-Timing: db;dur=205.1;desc="2 queries", app;dur=7.3, total;dur=212.4` (milliseconds). The browser's
  network panel shows them under _Timing_. `db` is the time the database was busy (parallel queries count once),
  `app` is everything else. The dev database sits behind an SSH tunnel (~100 ms per round trip), so most of
  `db` is network time.
- Bodies over 1 KB are gzip-compressed when the request sends `Accept-Encoding: gzip` (`Vary: Accept-Encoding`).
  The timing headers measure the handler, not the transfer, and are the same with or without compression.
- **Lists use a cursor.** A list response carries `nextCursor` (a string, or `null` on the last page). Send it
  back as `?cursor=…` to get the next page. Do not build cursors yourself.
- Errors always have this shape:
  ```json
  {
    "error": {
      "code": "INVALID_CREDENTIALS",
      "message": "Invalid store, email or password",
      "requestId": "4a82…"
    }
  }
  ```
  Validation errors add `details: [{ "path": "email", "message": "…" }]`.

## Authentication: how the frontend uses the token

1. Call a login endpoint and keep `token` and `expiresAt` from the response.
2. Send it on every authenticated call: `Authorization: Bearer <token>`.
3. Keep the token **in memory** (React state or context). If it must survive a reload, use `sessionStorage`, not
   `localStorage`, and never put it in a URL. Do not render raw HTML (`dangerouslySetInnerHTML`): an XSS could
   read the token.
4. When `expiresAt` has passed, or any call returns `401` with `TOKEN_EXPIRED` or `TOKEN_INVALID`, drop the token
   and go back to login. Tokens last 2 hours and there is no refresh token.
5. **The store always comes from the token.** Merchant and shopper endpoints never take a store id in the path,
   query or body. If you send one, it is removed and logged as a tampering attempt.

The token is an HS256 JWT (`iss: "souqly"`, `aud: "souqly-api"`). Its claims are `sub` (user id), `role`,
`storeId`, `tenantId` and `customerId`. You may decode it for display, but the server never trusts anything it
did not sign.

---

## POST `/api/auth/login`

Login for customers and merchants. An email is unique **per store**, so the store must be named.

Request:

```json
{
  "storeSlug": "souqly-demo-store",
  "email": "merchant201@souqly.test",
  "password": "…"
}
```

- `storeSlug`: `^[a-z0-9-]{1,120}$`. `email`: trimmed and lower-cased. `password`: 1–200 characters.

Response `200`:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIs…",
  "expiresAt": "2026-12-18T01:10:00.000Z",
  "user": {
    "id": 202,
    "role": "merchant",
    "email": "merchant201@souqly.test",
    "storeId": 201,
    "customerId": null
  }
}
```

Errors: `400 VALIDATION_FAILED`, `401 INVALID_CREDENTIALS` (the same answer for an unknown store, an unknown email
or a wrong password), `429 RATE_LIMITED` (more than 10 attempts in 5 minutes for one IP + email).

```bash
curl -s -X POST http://localhost:4000/api/auth/login -H "Content-Type: application/json" \
  -d '{"storeSlug":"souqly-demo-store","email":"shopper1@demo.souqly.test","password":"<DEMO_PASSWORD>"}'
```

## POST `/api/auth/admin/login`

Platform admin only (an account without a store).

Request: `{ "email": "admin@souqly.test", "password": "…" }` → `200` with the same body as login,
`user.role = "admin"` and `storeId: null`. Errors: `400`, `401 INVALID_CREDENTIALS`, `429`.

## POST `/api/auth/register`

Creates a **customer** of one store and returns a token, as login does.

Request:

```json
{
  "storeSlug": "souqly-demo-store",
  "email": "new.user@example.com",
  "password": "Secret-pass-123",
  "firstName": "Lina",
  "lastName": "Haddad",
  "phone": "+970599000000",
  "city": "Jenin"
}
```

- `password`: 10–200 characters, with at least one letter and one digit.
- `firstName` and `lastName`: 1–60 characters. `phone` (≤ 30) and `city` (≤ 80) are optional.

Response `201`: `{ token, expiresAt, user: { role: "customer", storeId, customerId, … } }`.

Errors: `400 VALIDATION_FAILED`, `404 STORE_NOT_FOUND`, `409 EMAIL_TAKEN` (already a customer or a login in that
store), `429`.

```bash
curl -s -X POST http://localhost:4000/api/auth/register -H "Content-Type: application/json" \
  -d '{"storeSlug":"souqly-demo-store","email":"new.user@example.com","password":"Secret-pass-123","firstName":"Lina","lastName":"Haddad"}'
```

## GET `/api/auth/me`

Any authenticated user. It re-reads the account, so a deleted account gets `401`.

Response `200`:

```json
{
  "user": {
    "id": 202,
    "role": "merchant",
    "email": "merchant201@souqly.test",
    "storeId": 201,
    "customerId": null
  },
  "store": {
    "id": 201,
    "slug": "souqly-demo-store",
    "name": "Souqly Demo Store (test data)",
    "currency": "USD"
  }
}
```

`store` is `null` for the admin. Errors: `401 TOKEN_MISSING | TOKEN_INVALID | TOKEN_EXPIRED`.

```bash
curl -s http://localhost:4000/api/auth/me -H "Authorization: Bearer $TOKEN"
```

---

## Public catalog (no token)

The store is named by its public `slug`. Only active products are shown. Money is a string.

| Method | Path                             | Query                                                                                                      | 200 response                                                                                                  |
| ------ | -------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/stores`                    | `cursor`                                                                                                   | `{ stores: [{ id, name, slug, currency, products, preview: [{ id, category, title }] }], nextCursor }` (24 per page; `products` = active count, `preview` = up to 4 newest active products) |
| GET    | `/api/stores/:slug`              | —                                                                                                          | `{ store: { id, name, slug, currency } }`                                                                     |
| GET    | `/api/stores/:slug/categories`   | —                                                                                                          | `{ categories: [{ category, products }] }` (for the filter)                                                   |
| GET    | `/api/stores/:slug/products`     | `category`, `sort` = `newest` (default) or `price_asc`, `cursor`; `page` = 1–3 (only for the default list) | `{ products: [{ id, sku, title, category, price, stock_qty }], sort, category, nextCursor }` (24 per page)    |
| GET    | `/api/stores/:slug/products/:id` | —                                                                                                          | `{ product: { id, sku, title, category, price, stock_qty, store_name, slug } }`                               |
| GET    | `/api/stores/:slug/search`       | `q` (2–64 chars)                                                                                           | `{ query, products: [{ id, title, price }] }` (top 24, by title)                                              |
| GET    | `/api/search`                    | `q` (2–64 chars)                                                                                           | `{ query, products: [{ id, title, category, price, store: { id, name, slug, currency } }] }` (all stores, top 24, cheapest first; `price` is in `store.currency`) |

- `q` is matched as plain text inside the title: `%` and `_` have no special meaning.
- Errors: `400 VALIDATION_FAILED` (bad slug, `q` too short, `page` > 3 or `page` with `sort`/`category`/`cursor`),
  `404 STORE_NOT_FOUND`, `404 NOT_FOUND` (product missing, inactive, or in another store).
- Search is a substring scan until T02 (marketplace search ≈ 70 ms in the database today, more under load).

---

## Merchant endpoints (role `merchant`, own store only)
The store is the token's store. A product or order from another store answers **404**, as if it did not exist.
Lists return `nextCursor` (50 per page).

**Products**

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/merchant/products` | `cursor`, or `q` (title/SKU contains, top 50), or `low=1` (active, stock < 10) | `{ products: [{ id, sku, title, category, price, stock_qty, is_active, created_at }], nextCursor }` |
| POST | `/api/merchant/products` | `{ sku, title, category, price, stock_qty?: 0, is_active?: true }` | `201 { product }` · `409 SKU_TAKEN` |
| GET | `/api/merchant/products/:id` | — | `{ product }` |
| PATCH | `/api/merchant/products/:id` | any of `{ title, category, price, is_active }` | `{ product }` |
| PATCH | `/api/merchant/products/:id/stock` | `{ "delta": -3 }` (non-zero integer) | `{ product }` · `409 STOCK_NEGATIVE { stock_qty, delta }` |

Stock changes are one atomic statement. Two tabs adjusting at once never lose an update, and stock never goes
below zero.

**Orders**

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/merchant/orders` | `status`, `cursor` | `{ orders: [{ id, order_number, customer_id, status, total, created_at }], nextCursor }` |
| GET | `/api/merchant/orders/:id` | — | `{ order, items, payments, allowed: ["fulfilled", …] }` |
| PATCH | `/api/merchant/orders/:id/status` | `{ "status": "shipped" }` | `{ change: { from, to, restocked }, order, allowed }` · `409 INVALID_TRANSITION { from, to, allowed }` |

- Allowed moves:
  - pending → paid → fulfilled → shipped → delivered;
  - pending/paid → cancelled;
  - paid/fulfilled/shipped/delivered → refunded.
- `cancelled` and `refunded` are final. Show only the buttons in `allowed`.
- Cancel and refund put every line back in stock and mark the payment `refunded`, in one transaction.
  A second cancel/refund is refused, so stock comes back exactly once.
- `GET /api/merchant/orders` without `status` is slow on big stores until T02 (seconds). With `status` it is faster.

**Dashboard and customers**

| Method | Path | Response |
|---|---|---|
| GET | `/api/merchant/dashboard` | `{ asOf, since, blocks: { kpis, activeCustomers, dailySales, topProducts, paymentMix, lowStock }, totalMs }`; each block is `{ data, ms }`. `activeCustomers.data` = `{ customers }`: distinct buyers of the window's orders (not cancelled/refunded) |
| GET | `/api/merchant/dashboard/funnel` | `{ asOf, since, funnel: [{ event_type, n }], ms }` |
| GET | `/api/merchant/customers` | `{ customers: [{ id, email, first_name, last_name, city, created_at }], nextCursor }` |

- "Last 30 days" (funnel: 7 days) = whole UTC days ending with the day of **the store's newest order** (`asOf`); `since` is midnight UTC of the first day, the same for every block. The dataset ends in Sept 2026, while the demo store is live.
- Show each block's `ms`, which is useful in the video.
- **Load the funnel separately, after the dashboard, with a spinner.** It scans the 44M-row `events` table (≈ 20 s until T02).
  It answers `503 QUERY_TIMEOUT` after 120 s.

## Admin endpoints (role `admin`, platform-wide)

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/api/admin/tenants` | — | `{ tenants: [{ id, name, plan, stores }] }` |
| GET | `/api/admin/stores` | `cursor` | `{ stores: [{ id, name, slug, currency, tenant_id, tenant_name, plan, created_at }], nextCursor }` |
| GET | `/api/admin/reports/daily` | `until=YYYY-MM-DD`, `currency=ISO` | `{ since, until, currency, currencies: [{ currency, stores }], days: [{ d, orders, gmv }], ms }` (30 whole UTC days, one currency) |
| GET | `/api/admin/health` | — | `{ status, uptimeS, db: { ok, ms, pool }, redis: { ok, ms }, counters: { queryTimeouts, txRetries, tenantViolationAttempts, loginFailures }, memoryMb }` |

- The daily report window is 30 whole UTC days ending with `until`, else the server's `REPORT_ANCHOR` (2026-09-12, the end of the dataset), else the newest order's day.
- GMV is per currency, never summed across currencies: `currency` defaults to the one with the most stores; `currencies` feeds the selector. `400` for a code that is not three capitals. ≈ 0.5 s (covering index per store of that currency).
- Merchant and shopper tokens get `403 FORBIDDEN_ROLE` here, and admin tokens get `403` on merchant and shopper endpoints.

---

## Cart (role `customer`)

One cart per shopper and store, kept for 7 days after the last change. The cart does **not** check price or
stock: it shows each line's current facts and a `problem`. Checkout re-checks everything under lock.

| Method | Path                         | Body                                                                            | 200/201 response |
| ------ | ---------------------------- | ------------------------------------------------------------------------------- | ---------------- |
| GET    | `/api/cart`                  | —                                                                               | `{ cart }`       |
| POST   | `/api/cart/items`            | `{ "productId": 60002, "qty": 2 }` (qty 1–99, default 1, **added** to the line) | `201 { cart }`   |
| PATCH  | `/api/cart/items/:productId` | `{ "qty": 3 }` (sets the line; 0 removes it)                                    | `{ cart }`       |
| DELETE | `/api/cart/items/:productId` | —                                                                               | `{ cart }`       |

```json
{
  "cart": {
    "lines": [
      {
        "productId": 60002,
        "qty": 2,
        "sku": "DEMO-0001",
        "title": "…",
        "price": "18.50",
        "stockQty": 100,
        "lineTotal": "37.00",
        "problem": null
      }
    ],
    "itemCount": 2,
    "subtotal": "37.00",
    "canCheckout": true
  }
}
```

- `problem`: `null`, `"inactive"`, `"out_of_stock"`, `"insufficient_stock"` or `"unavailable"`.
- `subtotal` counts only lines without a problem.
- Show the problem on the line and disable the checkout button while `canCheckout` is false.
- Errors:
  - `404 NOT_FOUND`: the product is not in your store.
  - `409 PRODUCT_UNAVAILABLE`: adding an inactive product.
  - `409 QTY_LIMIT`: more than 99 of one product.
  - `409 CART_FULL`: more than 50 different products.
  - `503 CART_UNAVAILABLE`: Redis is down.

## Checkout (role `customer`)

`POST /api/checkout`. The cart becomes an order in **one transaction** (see `docs/transactions.md`).

Headers: `Authorization`, and **`Idempotency-Key`** (required: 8–64 characters `A-Z a-z 0-9 _ -`).

- Create one key (e.g. `crypto.randomUUID()`) when the shopper opens the review step.
- Send the **same** key on every retry of that checkout, and on a double click.
- Make a new key only for a new checkout.

```json
{
  "shipping": { "city": "Jenin", "country": "PS" },
  "payment": { "provider": "card" }
}
```

- `provider`:
  - `card`, `paypal`, `wallet`: the order is `paid` and the payment `captured`.
  - `cod`, `bank_transfer`: the order is `pending` and the payment `authorized`.
- Shipping is `5.00`, or free from a subtotal of `50.00`. Discount is `0.00`.
- Dev/test only: `"payment": { "provider": "card", "simulate": "decline" }` forces a declined payment.

Response `201` (new order), or `200` with the header `Idempotent-Replayed: true` (same key again: the first order,
nothing charged twice). In both cases the body is the same shape:

```json
{
  "order": {
    "id": 6000015,
    "order_number": "S201-00000001",
    "store_id": 201,
    "status": "paid",
    "currency": "USD",
    "subtotal": "49.90",
    "shipping_fee": "5.00",
    "discount": "0.00",
    "total": "54.90",
    "item_count": 3,
    "created_at": "2026-12-18 00:14:59"
  },
  "items": [
    {
      "product_id": 60002,
      "title": "…",
      "quantity": 2,
      "unit_price": "18.50",
      "line_total": "37.00"
    }
  ],
  "payments": [
    {
      "provider": "card",
      "status": "captured",
      "amount": "54.90",
      "currency": "USD",
      "created_at": "…"
    }
  ]
}
```

After a `201` the cart is empty.

| Error                               | Meaning                                                     | What the UI does                                                 |
| ----------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------- |
| `400 VALIDATION_FAILED`             | missing/bad `Idempotency-Key` or body                       | fix the form                                                     |
| `400 CART_EMPTY`                    | nothing to buy                                              | back to the store                                                |
| `402 PAYMENT_FAILED`                | payment declined; **no order was created, nothing charged** | let the shopper pick another payment; the same key may be reused |
| `409 OUT_OF_STOCK`                  | `details: { productId, requested, available }`              | show it on that line; the cart is unchanged                      |
| `409 PRODUCT_UNAVAILABLE`           | `details: { productId }` (deactivated meanwhile)            | ask to remove the line                                           |
| `422 IDEMPOTENCY_KEY_REUSED`        | this key was used for a different checkout                  | make a new key                                                   |
| `503 TX_CONFLICT` / `QUERY_TIMEOUT` | contention; safe to retry **with the same key**             | retry                                                            |

---

## Shopper endpoints (role `customer`)

Your own orders in your own store only. Anything else is `404`.

| Method | Path                                                 | Query    | 200 response                                                                                                                                                                                                                               |
| ------ | ---------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/me/orders`                                     | `cursor` | `{ orders: [{ id, order_number, status, total, created_at }], nextCursor }` (newest first, 20 per page)                                                                                                                                    |
| GET    | `/api/me/orders/:orderNumber` (e.g. `S001-00000042`) | —        | `{ order: { id, order_number, store_id, status, subtotal, shipping_fee, discount, total, created_at }, items: [{ product_id, title, quantity, unit_price, line_total }], payments: [{ provider, status, amount, currency, created_at }] }` |
| GET    | `/api/me/recently-viewed`                            | —        | `{ products: [{ product_id, title, price, last_seen }] }` (up to 10)                                                                                                                                                                       |

**`/api/me/recently-viewed`** scanned the 44M-row `events` table in the T01 baseline (≈ 27 s); with the T02
index on the partitioned table it takes ≈ 2 ms of server time (evidence/t06). Still load it after the page. Over
120 s it would answer `503 QUERY_TIMEOUT`.

### Product views (role `customer`)

| Method | Path                         | Body                     | Response |
| ------ | ---------------------------- | ------------------------ | -------- |
| POST   | `/api/events/product-view`   | `{ "productId": 60002 }` | `204` (no body) |

- One `product_view` row in `events` (this month's partition). Store, tenant and customer come from the token;
  the body takes only `productId` (any other field is `400 VALIDATION_FAILED`).
- Send it once per product per browser session, only when a shopper is signed in. Guests send nothing.
- Errors: `401` without a token, `403 FORBIDDEN_ROLE` for merchant/admin tokens, `404 NOT_FOUND` when the product
  is not an active product of the token's store, `429 RATE_LIMITED` past 30 views a minute per shopper.

---

## Error codes

| HTTP | code                  | When                                                                                                       |
| ---- | --------------------- | ---------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_FAILED`   | The body, params or query failed validation (`details` lists the fields)                                   |
| 400  | `INVALID_JSON`        | The body is not valid JSON                                                                                 |
| 401  | `INVALID_CREDENTIALS` | Login failed (store, email or password)                                                                    |
| 401  | `TOKEN_MISSING`       | No `Authorization` header on a protected endpoint                                                          |
| 401  | `TOKEN_INVALID`       | Bad scheme, malformed token, wrong signature or algorithm, wrong issuer/audience, bad claims, account gone |
| 401  | `TOKEN_EXPIRED`       | The token has expired: log in again                                                                        |
| 403  | `FORBIDDEN_ROLE`      | Your role may not use this endpoint (e.g. the admin on merchant routes)                                    |
| 403  | `TENANT_MISSING`      | A store-scoped endpoint, but the token carries no store or customer                                        |
| 404  | `NOT_FOUND`           | No such resource **in your store** (other stores' data is never confirmed)                                 |
| 404  | `STORE_NOT_FOUND`     | Unknown store slug (register, catalog)                                                                     |
| 404  | `ROUTE_NOT_FOUND`     | No such endpoint                                                                                           |
| 409  | `EMAIL_TAKEN`         | Register: the email is already used in that store                                                          |
| 413  | `BODY_TOO_LARGE`      | Body over 100 KB                                                                                           |
| 429  | `RATE_LIMITED`        | Too many requests (login: 10 per 5 minutes per IP + email; API: 600 per minute per IP)                     |
| 500  | `INTERNAL`            | Unexpected server error: report the `requestId`                                                            |
| 503  | `DB_UNAVAILABLE`      | The database (or the SSH tunnel) is unreachable. `Retry-After` is set                                      |
| 503  | `QUERY_TIMEOUT`       | A query hit its server-side time limit (expected on some reports until T02). `Retry-After` is set          |
| 503  | `TX_CONFLICT`         | A transaction kept deadlocking after its retries; safe to retry                                            |
