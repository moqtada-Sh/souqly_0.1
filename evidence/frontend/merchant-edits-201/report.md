# Merchant catalogue writes on store 201, through the UI, then restored

Run 2026-12-18T22:04:11.597Z · merchant201 · production build (vite preview) · backend on the dev machine, MySQL through the SSH tunnel.
Writes allowed out of the browser: sign-in, POST /merchant/products, PATCH /merchant/products/:id and /:id/stock (everything else aborted).

## Calls

| step | call | status | Server-Timing |
|---|---|---|---|
| +10 from the dashboard | `PATCH /merchant/products/60011/stock` | 200 | `db;dur=213.7;desc="2 queries", app;dur=17.2, total;dur=230.9` |
| price edit | `PATCH /merchant/products/60002` | 200 | `db;dur=210;desc="2 queries", app;dur=20.8, total;dur=230.9` |
| hide a product | `PATCH /merchant/products/60003` | 200 | `db;dur=201.4;desc="2 queries", app;dur=3.6, total;dur=205` |
| new product | `POST /merchant/products` | 201 | `db;dur=213.3;desc="2 queries", app;dur=11.8, total;dur=225.2` |

## Database (backend/scripts/demo-state.ts, store_id = 201)

**Before → after the writes**

- price DEMO-0001: 18.50 → 19.75
- active DEMO-0002: true → false
- stock DEMO-0010: 5 → 15
- stock DEMO-E2E-1: — → 7
- price DEMO-E2E-1: — → 11.00
- active DEMO-E2E-1: — → true
- products: 12 → 13
- orders 1 ({"S201-00000001":"fulfilled"}), payments {"captured":1}, next_seq 2: unchanged

**Before → after the restore** (`npx tsx scripts/demo-snapshot.ts restore`, i.e. restoreDemo + assertGapFree)

- (no difference)
- gap-free: true; S201-00000001 is fulfilled

Files: state_before.json, state_after_writes.json, state_after_restore.json, snapshot.json (what restoreDemo put back).
Screenshots: evidence/frontend/screenshots/f3/{dashboard-restocked,products-edited,product-new-filled,products-with-new}/.
