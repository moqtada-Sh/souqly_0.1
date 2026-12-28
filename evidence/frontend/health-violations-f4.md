# Health page: tenant-violation counter rising live (F4)

Run 2026-12-28T04:32:46.753Z · admin health page open (polling every 5 s) · merchant201 (store 201) asked three times for order #5999983 of store 1:
`GET /api/merchant/orders/5999983` → 404 each time (the tenant predicate finds nothing; the API counts the attempt and logs it, no DB write).

Counter on the page: 3 → 6, within one poll. Screenshot: screenshots/f4/health-violations/en-light-desktop.png.
