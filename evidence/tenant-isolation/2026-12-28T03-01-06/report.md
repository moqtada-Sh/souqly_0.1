# Tenant isolation proof

Run: 2026-12-28T03:01:19.372Z · command: `npm run proof:isolation` (backend/) · result: **18/18 PASS**

- A   = merchant of the demo store (id 201, souqly-demo-store)
- B   = merchant of store 2 (doyle-ltd-shop-2)
- C   = demo customer shopper1@demo.souqly.test
- D   = real customer of rodriguez-figueroa-and-sanchez-market-1
- ADM = platform admin

Writes may only target the demo store: the single write attempt (case 3) is a real-store merchant trying to change a demo product.

| # | actor | attempt | expected | actual | violation log | result | request id | details |
|---|---|---|---|---|---|---|---|---|
| 1 | A | GET own product (control) | 200 | 200 | no | PASS | `90c08fc2-7e01-4bb2-b277-9f9ab652b2d8` |  |
| 2 | A | GET product of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `bc01e1ce-469d-4a4d-9aa8-86bf14a7b691` | log: cross_store target=product:2544 store=2 |
| 3 | B | PATCH price of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `45fd4f9d-0f7a-4c81-b1c0-e86d2989905a` | log: cross_store target=product:60002 store=201; price before 18.50, after 18.50 |
| 4 | A | GET order of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `f5732d5d-7e0c-4671-8255-9c5f465e62ec` | log: cross_store target=order:5999991 store=2 |
| 5 | C | GET /me/orders of customer D (store rodriguez-figueroa…) | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `d506249b-c9d5-44bb-a1ee-cbf96f94c225` | log: cross_store target=order:S001-00719306 store=1 |
| 5c | D | GET own order (control for 5) | 200 | 200 | no | PASS | `c4fc14f2-e8e3-4b13-89c2-e1c94a6b4a67` |  |
| 6 | A | GET own product with ?storeId=2 + body store_id | 200 + violation log | 200 | yes | PASS | `0c521f85-0db3-4b29-b9bb-960ec66b6207` | log: param_tampering target=store_param:null store=2 |
| 7 | A | login with store 2's slug and A's email | 401 INVALID_CREDENTIALS | 401 INVALID_CREDENTIALS | — | PASS | `a17a4160-7ac1-4892-9c55-42b45c363c4f` |  |
| 8a | — | forged token (wrong_secret) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `d79b7dc2-d823-48a8-b50f-d35c4f00cc78` |  |
| 8b | — | forged token (alg_none) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `831eef70-679c-420b-8b75-78c60b66cf94` |  |
| 8c | — | forged token (expired) claiming store 2 | 401 TOKEN_EXPIRED | 401 TOKEN_EXPIRED | — | PASS | `a7f63975-c071-4d18-8b37-dd99bed88c47` |  |
| 9 | ADM | GET merchant endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `61aa66ac-b3c4-4bbd-b2d3-83caf2c5f667` |  |
| 10 | none | GET merchant endpoint without token | 401 TOKEN_MISSING | 401 TOKEN_MISSING | — | PASS | `cdb5eba9-3ab1-4da0-81cd-cde6fa53e845` |  |
| 11 | B | PATCH stock (delta -5) of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `0b823764-b81d-42b5-b5b8-5301c727fe19` | log: cross_store target=product:60002 store=201; stock before 100, after 100 |
| 12 | B | PATCH status of a demo-store order to refunded | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `9e0efcb9-23ae-431a-b96c-0e35b9d17ec3` | log: cross_store target=order:6002911 store=201; status before paid, after paid |
| 13 | A | GET /merchant/customers: only own store | 200 | 200 | no | PASS | `24b654f8-2846-4448-b965-2b870e51e8e6` | 5 rows, 5 in store 201 |
| 14 | C | customer GET merchant dashboard | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `1cd5610e-8b90-4f0c-b48f-1346315fda14` |  |
| 15 | A | merchant GET admin endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `1ac8957b-ca0a-4a67-bcdc-826750a20334` |  |

`tenant-violations.log` holds the matching log lines (one JSON object per line, joined by request id).
