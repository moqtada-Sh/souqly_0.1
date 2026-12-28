# Tenant isolation proof

Run: 2026-12-28T02:32:27.169Z · command: `npm run proof:isolation` (backend/) · result: **18/18 PASS**

- A   = merchant of the demo store (id 201, souqly-demo-store)
- B   = merchant of store 2 (doyle-ltd-shop-2)
- C   = demo customer shopper1@demo.souqly.test
- D   = real customer of rodriguez-figueroa-and-sanchez-market-1
- ADM = platform admin

Writes may only target the demo store: the single write attempt (case 3) is a real-store merchant trying to change a demo product.

| # | actor | attempt | expected | actual | violation log | result | request id | details |
|---|---|---|---|---|---|---|---|---|
| 1 | A | GET own product (control) | 200 | 200 | no | PASS | `cb1f85f3-aabc-424c-b6e5-b39d2e9af9c0` |  |
| 2 | A | GET product of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `bd8bd3da-9e15-4fcd-b9d8-a8bb35204c5e` | log: cross_store target=product:2544 store=2 |
| 3 | B | PATCH price of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `ad247774-331b-437b-9b72-fddd8c381ac9` | log: cross_store target=product:60002 store=201; price before 18.50, after 18.50 |
| 4 | A | GET order of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `6519e0d0-3e0f-4be7-adce-892bf20b327a` | log: cross_store target=order:5999991 store=2 |
| 5 | C | GET /me/orders of customer D (store rodriguez-figueroa…) | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `76bc11a2-8081-4df1-afc8-d3b55ef1ee20` | log: cross_store target=order:S001-00719306 store=1 |
| 5c | D | GET own order (control for 5) | 200 | 200 | no | PASS | `e21c83e2-5037-4f37-b593-adbfcc69652b` |  |
| 6 | A | GET own product with ?storeId=2 + body store_id | 200 + violation log | 200 | yes | PASS | `870c8055-d0f7-4da9-bed0-569e79595307` | log: param_tampering target=store_param:null store=2 |
| 7 | A | login with store 2's slug and A's email | 401 INVALID_CREDENTIALS | 401 INVALID_CREDENTIALS | — | PASS | `1fecef18-43ee-477d-99b2-ace48e59d5ce` |  |
| 8a | — | forged token (wrong_secret) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `f102af01-b26b-47bc-8827-5252d4d7040f` |  |
| 8b | — | forged token (alg_none) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `0a359872-c488-452c-899e-4ce8ce3e8774` |  |
| 8c | — | forged token (expired) claiming store 2 | 401 TOKEN_EXPIRED | 401 TOKEN_EXPIRED | — | PASS | `044e9741-1dd2-4b0d-9144-e1c7906d96a2` |  |
| 9 | ADM | GET merchant endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `23e6ba0b-e848-427f-b27b-5434257bd84c` |  |
| 10 | none | GET merchant endpoint without token | 401 TOKEN_MISSING | 401 TOKEN_MISSING | — | PASS | `1217f470-3a10-4e01-a406-5375f9499c07` |  |
| 11 | B | PATCH stock (delta -5) of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `adee79f0-3872-434f-b952-6e60401abb1d` | log: cross_store target=product:60002 store=201; stock before 100, after 100 |
| 12 | B | PATCH status of a demo-store order to refunded | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `83b0ade9-0d26-4586-b5da-ef18d416ff11` | log: cross_store target=order:6002848 store=201; status before paid, after paid |
| 13 | A | GET /merchant/customers: only own store | 200 | 200 | no | PASS | `2aa6f3b7-0999-4f2f-90fb-4365cba17199` | 5 rows, 5 in store 201 |
| 14 | C | customer GET merchant dashboard | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `6bc44280-7fb8-447b-94e7-c18e045cc3e2` |  |
| 15 | A | merchant GET admin endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `3e06fc03-f7e4-433b-9ff1-171d2e0a146c` |  |

`tenant-violations.log` holds the matching log lines (one JSON object per line, joined by request id).
