# Response compression (gzip, bodies > 1 KB) — 19 Dec 2026

Change: `compression` 1.8.2 middleware in `backend/src/app.ts`, `threshold: 1024`, registered right after the timing
middleware. Why: Lighthouse `uses-text-compression` flagged the API's JSON (home page: /api/stores 9.3 KB sent plain).

Order matters: compression wraps `res.writeHead` on top of the timing middleware's own wrapper, so
`Server-Timing` and `X-Response-Time` are still set just before the headers go out. They still measure the
handler, not the transfer.

## Bytes on the wire (curl -H "Accept-Encoding: gzip", backend :4000, same data)

| request | before | after | |
|---|---|---|---|
| `GET /api/stores` (first page, 24 store cards) | 9,335 | 2,471 | −74% |
| `GET /api/search?q=lamp` | 4,336 | 1,168 | −73% |
| `GET /api/stores/souqly-demo-store/products?page=1` | 1,293 | 422 | −67% |
| `GET /api/stores/souqly-demo-store` (103 B, under the threshold) | 103 | 103 | not compressed |
| `GET /health` (under the threshold) | 115 | 112 | not compressed |

(/health went from 115 to 112 bytes only because its uptime value is shorter; it is not compressed.)

## Headers after the change

```
$ curl -s -o /dev/null -D - -H "Accept-Encoding: gzip" http://localhost:4000/api/stores
Vary: Origin, Accept-Encoding
Content-Encoding: gzip
Server-Timing: db;dur=292.3;desc="3 queries", app;dur=4.4, total;dur=296.7
X-Response-Time: 296.7ms
```

The same headers come through the vite preview proxy (:4173/api/stores, `content-encoding: gzip`, `server-timing`,
`x-response-time`), which is what the browser and the DB Insight HUD read.

## Checks
- New test in `backend/tests/catalog.test.ts`:
  - gzip on /api/stores with Server-Timing and X-Response-Time present and well formed;
  - no compression for a ~100 B body or for `Accept-Encoding: identity`.
- Backend suite after the change: 217 pass, 3 skipped (was 216 + this test).
- HUD: the `browse` HUD test passes, and the f4 HUD-vs-backend-log check passes against the restarted backend:
  3/3 requests, the log's ms within 2.1 ms of the HUD total (`evidence/frontend/hud-check-f4.md`).
