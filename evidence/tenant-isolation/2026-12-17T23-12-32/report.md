# Tenant isolation proof

Run: 2026-12-17T23:12:36.575Z · command: `npm run proof:isolation` (backend/) · result: **13/13 PASS**

- A   = merchant of the demo store (id 201, souqly-demo-store)
- B   = merchant of store 2 (doyle-ltd-shop-2)
- C   = demo customer shopper1@demo.souqly.test
- D   = real customer of rodriguez-figueroa-and-sanchez-market-1
- ADM = platform admin

Writes may only target the demo store: the single write attempt (case 3) is a real-store merchant trying to change a demo product.

| # | actor | attempt | expected | actual | violation log | result | request id | details |
|---|---|---|---|---|---|---|---|---|
| 1 | A | GET own product (control) | 200 | 200 | no | PASS | `44989ffd-4fa9-4b2d-af3c-c5bd7c4f06e5` |  |
| 2 | A | GET product of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `0b851194-cb2b-4fb2-b549-1cd77a6bb88f` | log: cross_store target=product:2544 store=2 |
| 3 | B | PATCH price of a demo-store product | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `ef48ad50-8f4c-4f68-9956-27227894c64c` | log: cross_store target=product:60002 store=201; price before 18.50, after 18.50 |
| 4 | A | GET order of store 2 | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `e3ffd595-d8a9-4559-89f5-6abfd2817787` | log: cross_store target=order:5999991 store=2 |
| 5 | C | GET /me/orders of customer D (store rodriguez-figueroa…) | 404 NOT_FOUND + violation log | 404 NOT_FOUND | yes | PASS | `21714dae-e648-41f8-a2d1-30f7c0602306` | log: cross_store target=order:S001-00719306 store=1 |
| 5c | D | GET own order (control for 5) | 200 | 200 | no | PASS | `84f4258b-ed66-4e30-bd04-3545f79b923b` |  |
| 6 | A | GET own product with ?storeId=2 + body store_id | 200 + violation log | 200 | yes | PASS | `d9fb7876-47a2-4a56-9cd9-5d7aa5e09af8` | log: param_tampering target=store_param:null store=2 |
| 7 | A | login with store 2's slug and A's email | 401 INVALID_CREDENTIALS | 401 INVALID_CREDENTIALS | — | PASS | `22f589c7-95fe-48e5-ac9c-40c24e89b0ca` |  |
| 8a | — | forged token (wrong_secret) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `81a1532d-9a86-4ca4-894f-cf14760ae504` |  |
| 8b | — | forged token (alg_none) claiming store 2 | 401 TOKEN_INVALID | 401 TOKEN_INVALID | — | PASS | `8e229681-2c7e-40ca-8b2c-4c6ecb818f20` |  |
| 8c | — | forged token (expired) claiming store 2 | 401 TOKEN_EXPIRED | 401 TOKEN_EXPIRED | — | PASS | `609f8a27-35bf-4ede-9759-bfa2c0f8a8e4` |  |
| 9 | ADM | GET merchant endpoint | 403 FORBIDDEN_ROLE | 403 FORBIDDEN_ROLE | — | PASS | `4c76d669-9049-4e2b-bdbc-0ee839bc300d` |  |
| 10 | none | GET merchant endpoint without token | 401 TOKEN_MISSING | 401 TOKEN_MISSING | — | PASS | `bc10a61f-d206-4e6f-be2d-e1bd9019e7be` |  |

`tenant-violations.log` holds the matching log lines (one JSON object per line, joined by request id).
