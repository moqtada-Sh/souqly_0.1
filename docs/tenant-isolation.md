# Tenant isolation in Souqly

**Goal:** one store never sees or changes another store's data, and a customer never sees another customer's
orders. Isolation has to be impossible to get wrong by accident, and it is proven live with one command:

```
cd backend
npm run proof:isolation
```

Isolation is enforced in three layers. Each one would stop an attack on its own, and the guard test keeps the
third layer from regressing.

## Layer 1 — the token
- After login the tenant is a **signed claim**. `storeId`, `tenantId` and `customerId` are copied from the
  `users`/`stores` rows at login, never from the request (`modules/auth/auth.service.ts`, `login`).
- Tokens are HS256 only, pinned to `iss: "souqly"` and `aud: "souqly-api"`, and expire after 2 h
  (`lib/jwt.ts`). The verifier accepts no other algorithm, so `alg: none` and RS/ES tokens are rejected. Claims are
  re-validated with zod after the signature check, so a well-signed token with `storeId: "2"` or `role: "root"`
  is still refused.
- `middleware/auth.ts` turns `Authorization: Bearer …` into `req.user` and returns 401 for everything else:
  `TOKEN_MISSING`, `TOKEN_INVALID` or `TOKEN_EXPIRED`.

## Layer 2 — the middleware
- `tenantScope()` (`middleware/tenant.ts`) builds `req.tenant = { storeId, tenantId }` **from `req.user` only**.
- Merchant and shopper routes never carry a store in the path.
- If a request carries `storeId`, `store_id`, `tenantId` or `tenant_id` in the query or body, or an `X-Store-Id` /
  `X-Tenant-Id` header, the parameter is **removed** before any handler runs. If its value differs from the token,
  the attempt is logged as `tenant_violation_attempt` with `reason: "param_tampering"`. The request then continues
  with the token's store (proof case 6).
- Admin tokens have no tenant, so they get `403 FORBIDDEN_ROLE` on merchant and shopper routes. A merchant or
  customer token without a store gets `403 TENANT_MISSING`.
- `requireRole(...)` checks the role from the token before anything else.

## Layer 3 — the SQL
- Every statement on a tenant-owned table (`customers, products, orders, order_items, payments, events, users`)
  carries `store_id = ?`, bound from `req.tenant.storeId`. Updates included: `UPDATE products SET price = ? WHERE
  id = ? AND store_id = ?`. If another store's id is sent, 0 rows change.
- **Types make it hard to forget.** `StoreId` is a branded number (`lib/tenant.ts`), and repository functions
  for tenant tables take a `TenantCtx` first, e.g. `productById(t: TenantCtx, id)`. A number from `req.params`
  is not a `StoreId`, so passing one does not type-check. Only `tenantScope()` (from the token) and trusted
  server code mint one.
- A customer's order lookup also binds `customer_id = ?` (`sql/orders.ts`), so other customers of the same store
  are invisible too. The same predicate was added to `db/t01/queries.js`.
- All SQL lives in `backend/src/sql/`. Nothing is inline elsewhere in the app.

### The guard test (T03)
`backend/tests/sql-tenant-guard.test.ts` imports every SQL string exported from `src/sql/`. Any SELECT/UPDATE
part that touches a tenant-owned table without `store_id = ?` (or `store_id <=> ?`), and any INSERT into one
without a `store_id` column, **fails `npm test`**. The few exceptions are listed in the test, each with its reason:

| Statement | Why it has no `store_id = ?` |
|---|---|
| `auth.ts:LOGIN_LOOKUP` | pre-auth login: the store is named by its unique slug in the same statement (`u.store_id = s.id`) |
| `auth.ts:ADMIN_BY_EMAIL` | the platform admin has no store (`role = 'admin' AND store_id IS NULL`) |
| `security.ts:PRODUCT_OWNER`, `ORDER_OWNER` | used only to write the violation log after the 404 is decided; never returned |

The test also checks that every allow-list entry still exists, and that the guard catches deliberately broken
statements. Forgetting the tenant key therefore breaks the build instead of leaking data.

## Why 404 and not 403
A request for another store's product, order or order number answers **404 `NOT_FOUND`**, the same as for an id
that does not exist. A 403 would confirm "this id exists, it is just not yours", which lets an attacker enumerate
other tenants' ids. The 404 is decided first. Only then, **for the log**, a cheap primary-key lookup
(`SELECT store_id FROM products WHERE id = ?`) finds the owner and writes the evidence line
(`lib/violations.ts`). For order numbers no lookup is needed, because the number names its store (`S001-…`). A
lookup failure never changes the response.

## Why registration never links to an existing customer
`customers` already holds 1.49M shoppers with emails. Registration **always creates a new `customers` row** and
answers `409 EMAIL_TAKEN` if the email exists in that store, as a customer or as a login. Linking a new login to an
existing `customers` row by email would let anyone who knows (or guesses) a shopper's email take over their
account and order history, because we do not verify email ownership. The `customers` and `users` inserts run in
**one transaction** (`withTransaction`). A failure after the first insert rolls both back: the test injects one
and checks that no orphan customer is left. A race between two registrations is settled by the UNIQUE keys
(`uq_customers_store_email`, `uq_users_store_email`): errno 1062 maps to 409, and the test checks that exactly one
of two concurrent requests wins.

Login gives no information either: an unknown store, an unknown email and a wrong password all return the same
`401 INVALID_CREDENTIALS`. The unknown paths still run a bcrypt comparison against a dummy hash, so the timing is
the same. Login is rate-limited to 10 attempts per 5 minutes per IP + email. Failures are logged as
`auth_login_failed` with a 12-character sha256 of the email, never the email, password or token.

## Evidence — the failed attempts
`npm run proof:isolation` starts the app in-process, logs in five actors and runs 18 cases. It prints the table
and writes `evidence/tenant-isolation/<timestamp>/` with:
- `report.md`: the table below, with request ids.
- `requests.json`: method, path, status and ms for each request; no tokens.
- `tenant-violations.log`: the captured `tenant_violation_attempt` log lines.

The script exits with code 1 if any case fails. **Writes only ever target the demo store**:
- the write attempts are a real-store merchant (B) trying to change a demo product's price (case 3), its stock
  (case 11), and the status of a demo order (case 12);
- each target is re-read afterwards to show it did not change;
- the demo order for case 12 is created through the real checkout and removed at the end, together with
  anything else written to the demo store during the run.

The actors are:
- **A** — merchant of the demo store (201).
- **B** — merchant of store 2.
- **C** — a demo customer.
- **D** — a real customer of store 1.
- **ADM** — the platform admin.

Latest run: `evidence/tenant-isolation/2026-12-18T13-59-14/` — **18/18 PASS, 8 violation lines** (previous: `2026-12-17T23-12-32/`, 13/13, before B6).

| # | actor | attempt | expected | actual | violation log |
|---|---|---|---|---|---|
| 1 | A | GET own product (control) | 200 | 200 | no |
| 2 | A | GET product of store 2 | 404 + log | 404 NOT_FOUND | yes (cross_store, product 2544, store 2) |
| 3 | B | PATCH price of a demo-store product | 404 + log, price unchanged | 404 NOT_FOUND; price 18.50 → 18.50 | yes (cross_store, store 201) |
| 4 | A | GET order of store 2 | 404 + log | 404 NOT_FOUND | yes (cross_store, order 5999991) |
| 5 | C | GET `/me/orders/S001-00719306` (customer D's) | 404 + log | 404 NOT_FOUND | yes (cross_store, store 1) |
| 5c | D | GET own order (control for 5) | 200 | 200 | no |
| 6 | A | GET own product with `?storeId=2` and body `store_id: 2` | 200 for **own** store + log | 200 | yes (param_tampering ×2) |
| 7 | A | login with store 2's slug and A's email | 401 | 401 INVALID_CREDENTIALS | — |
| 8a/b/c | — | forged tokens claiming store 2: wrong secret / `alg: none` / expired | 401 | 401 TOKEN_INVALID / TOKEN_INVALID / TOKEN_EXPIRED | — |
| 9 | ADM | GET merchant endpoint | 403 | 403 FORBIDDEN_ROLE | — |
| 10 | none | GET merchant endpoint without token | 401 | 401 TOKEN_MISSING | — |
| 11 | B | PATCH stock (delta −5) of a demo-store product | 404 + log, stock unchanged | 404 NOT_FOUND; stock 100 → 100 | yes (cross_store, product 60002, store 201) |
| 12 | B | PATCH status of a demo-store order to `refunded` | 404 + log, status unchanged | 404 NOT_FOUND; status paid → paid | yes (cross_store, order 6000057, store 201) |
| 13 | A | GET `/merchant/customers` | 200, own store only | 200; 5 rows, all in store 201 | no |
| 14 | C | customer GET merchant dashboard | 403 | 403 FORBIDDEN_ROLE | — |
| 15 | A | merchant GET admin endpoint | 403 | 403 FORBIDDEN_ROLE | — |

A violation line looks like this:
```json
{"level":40,"requestId":"0b851194-…","event":"tenant_violation_attempt","reason":"cross_store","userId":202,
 "role":"merchant","tokenStoreId":201,"targetType":"product","targetId":2544,"targetStoreId":2,
 "method":"GET","route":"/api/merchant/products/:id","ip":"127.0.0.1","msg":"tenant_violation_attempt"}
```
The same events are counted on `/metrics` as `souqly_tenant_violation_attempts_total{route,target}`, so the T09
dashboard can alert on them. `tests/isolation.test.ts` runs the same cases as assertions in `npm test`.

## Recommendation — database privileges (not changed)
`SHOW GRANTS` run as `souqly_app` (read-only, 18 Dec 2026):
```
GRANT USAGE ON *.* TO `souqly_app`@`localhost`
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, REFERENCES, INDEX, ALTER, CREATE VIEW, SHOW VIEW, TRIGGER
  ON `shopdb_full`.* TO `souqly_app`@`localhost`
```
The web app needs only **SELECT, INSERT, UPDATE, DELETE** on `shopdb_full`. Beyond that it holds
`CREATE, DROP, ALTER, INDEX, REFERENCES, CREATE VIEW, SHOW VIEW, TRIGGER`. With these, a SQL injection or a stolen
app password could drop tables or plant a trigger. Migrations already run as `souqly_dba`
(`db/schema/migrate.js`), so the app does not need DDL.

Recommended (to be run by the DBA, after approval):
```sql
REVOKE CREATE, DROP, REFERENCES, INDEX, ALTER, CREATE VIEW, SHOW VIEW, TRIGGER
  ON shopdb_full.* FROM 'souqly_app'@'localhost';
```
Also replace the current short password of `souqly_app` with a long random one.
