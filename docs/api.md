# Souqly API — contract for the frontend

Base URL (dev): `http://localhost:4000`. All endpoints are JSON. Business endpoints live under `/api`; ops
endpoints (`/health`, `/health/db`, `/health/redis`, `/metrics`) are at the root.

Status: **auth** and the **isolation probes** are live (phase 3). Catalog, cart, checkout, the full merchant
module and admin reports are added in the next phases; this file grows with them.

## Conventions
- Request bodies are JSON (`Content-Type: application/json`, max 100 KB).
- Money is a **string** with 2 decimals (`"18.50"`), never a float. Dates are `"YYYY-MM-DD HH:MM:SS"` in UTC.
- Every response has an `X-Request-Id` header. Error bodies carry the same id, so quote it in bug reports.
- Errors always have this shape:
  ```json
  { "error": { "code": "INVALID_CREDENTIALS", "message": "Invalid store, email or password", "requestId": "4a82…" } }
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
{ "storeSlug": "souqly-demo-store", "email": "merchant201@souqly.test", "password": "…" }
```
- `storeSlug`: `^[a-z0-9-]{1,120}$`. `email`: trimmed and lower-cased. `password`: 1–200 characters.

Response `200`:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs…",
  "expiresAt": "2026-12-18T01:10:00.000Z",
  "user": { "id": 202, "role": "merchant", "email": "merchant201@souqly.test", "storeId": 201, "customerId": null }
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
  "user": { "id": 202, "role": "merchant", "email": "merchant201@souqly.test", "storeId": 201, "customerId": null },
  "store": { "id": 201, "slug": "souqly-demo-store", "name": "Souqly Demo Store (test data)", "currency": "USD" }
}
```
`store` is `null` for the admin. Errors: `401 TOKEN_MISSING | TOKEN_INVALID | TOKEN_EXPIRED`.

```bash
curl -s http://localhost:4000/api/auth/me -H "Authorization: Bearer $TOKEN"
```

---

## Merchant endpoints (role `merchant`, own store only)
The store is the token's store. A product or order from another store answers **404** (as if it did not exist).

| Method | Path | Body | 200 response |
|---|---|---|---|
| GET | `/api/merchant/products/:id` | — | `{ product: { id, sku, title, category, price, stock_qty, is_active, created_at } }` |
| PATCH | `/api/merchant/products/:id` | `{ "price": "19.90" }` (> 0, up to 2 decimals) | `{ product }` after the update |
| GET | `/api/merchant/orders/:id` | — | `{ order: { id, order_number, customer_id, status, channel, currency, subtotal, shipping_fee, discount, total, item_count, created_at, updated_at } }` |

Errors: `400 VALIDATION_FAILED`, `401`, `403 FORBIDDEN_ROLE` (not a merchant), `404 NOT_FOUND`.
Phase 6 adds the product list, creation, stock, order status and the dashboard.

## Shopper endpoints (role `customer`)
| Method | Path | 200 response |
|---|---|---|
| GET | `/api/me/orders/:orderNumber` (e.g. `S001-00000042`) | `{ order: { id, store_id, status, subtotal, shipping_fee, discount, total, created_at } }` |

You only ever see **your own** orders in your own store. Anything else is `404`.
Phase 4 adds the order list, order items and payment.

---

## Error codes
| HTTP | code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | The body, params or query failed validation (`details` lists the fields) |
| 400 | `INVALID_JSON` | The body is not valid JSON |
| 401 | `INVALID_CREDENTIALS` | Login failed (store, email or password) |
| 401 | `TOKEN_MISSING` | No `Authorization` header on a protected endpoint |
| 401 | `TOKEN_INVALID` | Bad scheme, malformed token, wrong signature or algorithm, wrong issuer/audience, bad claims, account gone |
| 401 | `TOKEN_EXPIRED` | The token has expired: log in again |
| 403 | `FORBIDDEN_ROLE` | Your role may not use this endpoint (e.g. the admin on merchant routes) |
| 403 | `TENANT_MISSING` | A store-scoped endpoint, but the token carries no store or customer |
| 404 | `NOT_FOUND` | No such resource **in your store** (other stores' data is never confirmed) |
| 404 | `STORE_NOT_FOUND` | Register: unknown store slug |
| 404 | `ROUTE_NOT_FOUND` | No such endpoint |
| 409 | `EMAIL_TAKEN` | Register: the email is already used in that store |
| 413 | `BODY_TOO_LARGE` | Body over 100 KB |
| 429 | `RATE_LIMITED` | Too many requests (login: 10 per 5 minutes per IP + email; API: 600 per minute per IP) |
| 500 | `INTERNAL` | Unexpected server error: report the `requestId` |
| 503 | `DB_UNAVAILABLE` | The database (or the SSH tunnel) is unreachable. `Retry-After` is set |
| 503 | `QUERY_TIMEOUT` | A query hit its server-side time limit (expected on some reports until T02). `Retry-After` is set |
| 503 | `TX_CONFLICT` | A transaction kept deadlocking after its retries; safe to retry |
