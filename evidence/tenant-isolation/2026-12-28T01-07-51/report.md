# Tenant isolation proof

Run: 2026-12-28T01:08:00.493Z · command: `npm run proof:isolation` (backend/) · result: **18/18 PASS**

- A   = merchant of the demo store (id 201, souqly-demo-store)
- B   = merchant of store 2 (doyle-ltd-shop-2)
- C   = demo customer shopper1@demo.souqly.test
- D   = real customer of rodriguez-figueroa-and-sanchez-market-1
- ADM = platform admin

Writes may only target the demo store: the single write attempt (case 3) is a real-store merchant trying to change a demo product.

| # | actor | attempt | expected | actual | violation log | result | request id | details |
|---|---|---|---|---|---|---|---|---|
| 1 | A | GET own product (control) | 200 | 200 | no | PASS | `81c52d13-4cdd-41f5-837d-0fb5a081d9a7` |  |
| 2 | A | GET product of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `c0d77c3f-1cf0-4b1e-a889-0c2a7139cb00` | log: cross_store target=product:2544 store=2 |
| 3 | B | PATCH price of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `67ba482f-7227-4005-a2f3-22c494c58a3d` | log: cross_store target=product:60002 store=201; price before 18.50, after 18.50 |
| 4 | A | GET order of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `025475b3-7e8a-46fb-9289-b54384cd16a4` | log: cross_store target=order:5999991 store=2 |
| 5 | C | GET /me/orders of customer D (store rodriguez-figueroa…) | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `c8aa4a65-3a66-4cd5-aea2-2a1140b11e79` | log: cross_store target=order:S001-00719306 store=1 |
| 5c | D | GET own order (control for 5) | 200 | 200 | no | PASS | `64beb4da-c33a-425b-b0e1-404e2a2a108c` |  |
| 6 | A | GET own product with ?storeId=2 + body store_id | 200 + violation log | 200 | yes | PASS | `7f24b81b-480d-4e77-a94a-81b9d44c7f58` | log: param_tampering target=store_param:null store=2 |
| 7 | A | login with store 2's slug and A's email | 401 INVALID_CREDENTIALS | 401 INVALID_CREDENTIALS | — | PASS | `efa8527f-044d-473c-bdd9-9dd49dda5260` |  |
| 8a | — | forged token (wrong_secret) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `ff0e9388-8902-4388-b714-fc31a5f89498` |  |
| 8b | — | forged token (alg_none) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `7548d397-f362-4010-ac47-728f62d5b9a3` |  |
| 8c | — | forged token (expired) claiming store 2 | 401 TOKEN_EXPIRED | 401 TOKEN_EXPIRED | — | PASS | `9cbb6e7f-edf2-44f6-a1eb-45aeb72f731d` |  |
| 9 | ADM | GET merchant endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `d1ab807e-2641-4dd5-8a9c-6869771a81d6` |  |
| 10 | none | GET merchant endpoint without token | 401 TOKEN_MISSING | 401 TOKEN_MISSING | — | PASS | `a32d6580-2aa8-4a7f-b1a0-3671023714ef` |  |
| 11 | B | PATCH stock (delta -5) of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `0d5a9c6f-1c4c-4c67-8860-119c999cd65f` | log: cross_store target=product:60002 store=201; stock before 100, after 100 |
| 12 | B | PATCH status of a demo-store order to refunded | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `eee650f5-4ddd-4795-901c-81df6ad7471f` | log: cross_store target=order:6002785 store=201; status before paid, after paid |
| 13 | A | GET /merchant/customers: only own store | 200 | 200 | no | PASS | `bff0c6c6-88d0-4285-93ec-b73743c1f952` | 5 rows, 5 in store 201 |
| 14 | C | customer GET merchant dashboard | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `c48dc84f-3266-4bfc-9fc8-e31fe08899b0` |  |
| 15 | A | merchant GET admin endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `5bec91f0-b31c-48a7-ad59-01750b5d44fd` |  |

`tenant-violations.log` holds the matching log lines (one JSON object per line, joined by request id).
