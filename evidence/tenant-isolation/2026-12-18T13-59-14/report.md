# Tenant isolation proof

Run: 2026-12-18T13:59:23.203Z · command: `npm run proof:isolation` (backend/) · result: **18/18 PASS**

- A   = merchant of the demo store (id 201, souqly-demo-store)
- B   = merchant of store 2 (doyle-ltd-shop-2)
- C   = demo customer shopper1@demo.souqly.test
- D   = real customer of rodriguez-figueroa-and-sanchez-market-1
- ADM = platform admin

Writes may only target the demo store: the single write attempt (case 3) is a real-store merchant trying to change a demo product.

| # | actor | attempt | expected | actual | violation log | result | request id | details |
|---|---|---|---|---|---|---|---|---|
| 1 | A | GET own product (control) | 200 | 200 | no | PASS | `ef716da8-71ee-4092-900c-ff0fd1b0f3b3` |  |
| 2 | A | GET product of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `41a121fe-a813-4a9f-99ba-0c3650076259` | log: cross_store target=product:2544 store=2 |
| 3 | B | PATCH price of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `500fb92f-fff4-4b17-a025-34f81ae02d56` | log: cross_store target=product:60002 store=201; price before 18.50, after 18.50 |
| 4 | A | GET order of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `e278a2c3-9c4a-4fe6-83cf-bca4ae6f56f5` | log: cross_store target=order:5999991 store=2 |
| 5 | C | GET /me/orders of customer D (store rodriguez-figueroa…) | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `548d233f-9aad-4530-bc8e-c5f978d3e1c4` | log: cross_store target=order:S001-00719306 store=1 |
| 5c | D | GET own order (control for 5) | 200 | 200 | no | PASS | `09adfb00-eebd-47aa-988f-d28244a62457` |  |
| 6 | A | GET own product with ?storeId=2 + body store_id | 200 + violation log | 200 | yes | PASS | `f21c5905-9630-4fda-b21d-cd8e054ea7e2` | log: param_tampering target=store_param:null store=2 |
| 7 | A | login with store 2's slug and A's email | 401 INVALID_CREDENTIALS | 401 INVALID_CREDENTIALS | — | PASS | `7e3829b3-d514-4256-b9e3-f0dfc294fe7e` |  |
| 8a | — | forged token (wrong_secret) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `c3708027-1330-4ab6-aed3-600db9aaf756` |  |
| 8b | — | forged token (alg_none) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `af0a0357-73e9-4dca-90e9-a10b517ecf93` |  |
| 8c | — | forged token (expired) claiming store 2 | 401 TOKEN_EXPIRED | 401 TOKEN_EXPIRED | — | PASS | `0dbf51ae-7780-435c-9953-d6a702ab71f9` |  |
| 9 | ADM | GET merchant endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `0a9f375a-131b-4724-83c4-4ad47b7978cf` |  |
| 10 | none | GET merchant endpoint without token | 401 TOKEN_MISSING | 401 TOKEN_MISSING | — | PASS | `ccf57375-4589-4ffe-9934-53bd1230d1d3` |  |
| 11 | B | PATCH stock (delta -5) of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `cd64f76d-5ed5-4179-9f7c-37c3f3b8182a` | log: cross_store target=product:60002 store=201; stock before 100, after 100 |
| 12 | B | PATCH status of a demo-store order to refunded | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `4873db2b-4911-4197-9880-c2bf28658a56` | log: cross_store target=order:6000057 store=201; status before paid, after paid |
| 13 | A | GET /merchant/customers: only own store | 200 | 200 | no | PASS | `c1febc97-9aca-4ee4-b07e-d685539c5e8f` | 5 rows, 5 in store 201 |
| 14 | C | customer GET merchant dashboard | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `a6354b0a-9b27-465d-97f0-ed5684f8a611` |  |
| 15 | A | merchant GET admin endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `f3ef75f4-9eaf-4174-a79b-ba69fcdc5e22` |  |

`tenant-violations.log` holds the matching log lines (one JSON object per line, joined by request id).
