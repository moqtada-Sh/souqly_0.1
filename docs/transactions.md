# Transactions (T04)

Every write that touches more than one row or table runs as **one atomic transaction** through
`backend/src/db/tx.ts` (`withTransaction`). This file lists each one: its statements, isolation level, lock
order, invariants, retry policy, and what happens on failure.

Live demo: `cd backend && npm run demo:t04`. It shows a committed checkout, a forced failure that rolls back, and an
idempotent replay, with row counts before and after each step. The output goes to `evidence/t04/demo_<time>.txt`.
Tests: `backend/tests/cart-checkout.test.ts`, `backend/tests/register.tx.test.ts`.

## Common rules (db/tx.ts)

| Rule                                                                                                                          | Why                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Isolation **READ COMMITTED**, set per transaction                                                                             | We lock what we change explicitly (`FOR UPDATE`, `UPDATE`). REPEATABLE READ (the server default) would add gap/next-key locks on our range reads. Those locks block concurrent checkouts in the same store and add deadlock paths without protecting any invariant we rely on. |
| Every value is a `?` placeholder                                                                                              | No statement text is built from input (also not in the multi-statement batches).                                                                                                                                                                                               |
| **Retry the whole transaction** on 1213 (deadlock) and 1205 (lock wait timeout), up to `TX_MAX_ATTEMPTS` = 4                  | InnoDB rolls back the victim's whole transaction, so the only correct retry is from BEGIN. The function re-runs from scratch and re-reads everything.                                                                                                                          |
| Backoff `25 ms · 2^(n-1) · [0.5, 1.5)` (jitter)                                                                               | Two victims do not collide again at the same moment.                                                                                                                                                                                                                           |
| **Never retry after COMMIT was sent**                                                                                         | If COMMIT fails the outcome is unknown, so a retry could create a second order. The error goes to the client. The Idempotency-Key makes the client's retry safe.                                                                                                               |
| Every retry is logged (`event: tx_retry`, attempt, errno, waitMs) and counted (`db_tx_retries_total`, `db_tx_total{outcome}`) | T05 evidence and the T09 dashboard.                                                                                                                                                                                                                                            |
| Lock wait at most `DB_TX_LOCK_WAIT_S` = 5 s on the checkout pool (server default 50 s)                                        | A shopper must not wait 50 s for a row lock. After 5 s the result is 1205, then a retry, then a clean 503.                                                                                                                                                                     |
| Bad business input → `AppError` thrown inside the transaction → ROLLBACK, not retried                                         | For example out of stock (409) or payment declined (402).                                                                                                                                                                                                                      |

## 1. Checkout (`POST /api/checkout`) — the main one

Code: `modules/checkout/checkout.service.ts`, SQL in `src/sql/checkout.ts`.
Input:

- the shopper's Redis cart (product id → qty);
- shipping (city, country) and payment provider in the body;
- the `Idempotency-Key` header (required).

The store, tenant and customer come from the JWT only.

| Step | Statement(s)                                                                                                                                                                                                             | Locks taken                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| 0    | `SET TRANSACTION ISOLATION LEVEL READ COMMITTED; START TRANSACTION`                                                                                                                                                      | —                                                    |
| 1    | `SELECT … FROM idempotency_keys WHERE store_id = ? AND idem_key = ?` (plain read)                                                                                                                                        | none                                                 |
| 2    | `SELECT id, title, price, stock_qty, is_active FROM products FORCE INDEX (PRIMARY) WHERE id IN (…) AND store_id = ? ORDER BY id FOR UPDATE`                                                                              | X row locks on the cart's products, **ascending id** |
| 3    | validate in code: each product found in this store, active, `stock_qty ≥ qty`                                                                                                                                            | —                                                    |
| 4    | totals in integer cents from the **locked** prices                                                                                                                                                                       | —                                                    |
| 5    | `UPDATE store_order_seq SET next_seq = LAST_INSERT_ID(next_seq + 1) WHERE store_id = ?`                                                                                                                                  | X lock on the store's sequence row                   |
| 6    | `INSERT orders` (number `S<store>-<seq 8 digits>`), `INSERT order_items … FROM JSON_TABLE(?)`, `UPDATE products … SET stock_qty = stock_qty - q WHERE store_id = ? AND stock_qty >= q`, `INSERT events ('order_placed')` | new rows; already-locked products                    |
| 7    | payment authorisation (simulated provider)                                                                                                                                                                               | —                                                    |
| 8    | `INSERT payments`, `INSERT idempotency_keys` (PK `store_id, idem_key`)                                                                                                                                                   | new rows                                             |
| 9    | `COMMIT`                                                                                                                                                                                                                 | all released                                         |

**Invariants**:

- **Stock:** stock never goes below 0. It is checked under the lock, and the UPDATE has the extra guard `stock_qty >= q` because the column is a signed INT. The code also checks that the UPDATE changed exactly one row per line.
- **Order totals:** `subtotal = Σ qty × unit_price`, `total = subtotal + shipping_fee − discount`, and `item_count = Σ qty`. Everything is computed from the prices locked in step 2, never from the cart or the client.
- **Money:** amounts are never held in a float. DECIMAL values arrive as strings and are converted to integer cents (`lib/money.ts`).
- **Order numbers:** they are unique and **gap-free** per store. The sequence row is updated inside the transaction, so a rolled-back checkout also rolls back its number, unlike AUTO_INCREMENT. The demo shows this: the declined attempt used `S201-00000002` inside the transaction, and the next real order gets that number again.
- **One key, one order:** one `(store, Idempotency-Key)` produces at most one order.
- **All or nothing:** either all of order, items, payment, stock, event and key are written, or none of them.

### Demo cleanup and gap-free numbers

Tests and measurements that write go to the demo store (201) and clean up with `restoreDemo` (`backend/scripts/lib/demo-writes.ts`):

- `snapshotDemo()` records the highest order, event and product ids, `store_order_seq.next_seq` of store 201, and the stock and fields of each demo product.
- `restoreDemo()` deletes only the rows of store 201 with an id above the snapshot, children before parents: idempotency keys, payments, order items, events, orders, then new products. It puts back stock and product fields, and sets `next_seq` back to the snapshot value.
- **No gap.** The deleted orders are exactly the numbers taken since the snapshot. Order ids and numbers grow in the same order, because the sequence row lock is held until COMMIT. After the restore, the surviving numbers are still 1..n and `next_seq = n + 1`. The next order reuses the first deleted number: its number is reused, and no gap appears.
- **Guard.** `restoreDemo` ends with `assertGapFree()`. It checks that the store has n orders, that the highest number is n, and that `next_seq = n + 1`. Otherwise it throws, so a reset that went wrong surfaces at once and does not become a duplicate at the next checkout (`UNIQUE (store_id, order_number)`, migration 011).
- **Kept orders survive.** An order made before a snapshot is never touched. The real demo order `S201-00000001` (`evidence/frontend/checkout-201/`) survived a `measure:checkout` run of 21 orders that were all removed.
- **Limit.** A write to store 201 made by another process during a test window, between snapshot and restore, would be removed too. Do not run the write tests while placing demo orders by hand.

**Lock order and deadlocks**:

- Every checkout locks its products in ascending id order, and the store's sequence row after them.
- Two checkouts that share products therefore queue on the first shared product instead of each holding what the other needs.
- `FORCE INDEX (PRIMARY)` keeps the access path on the primary key, so rows are locked in id order. A scan of `uq_products_store_sku` would lock them in SKU order instead. `EXPLAIN` shows `Index range scan on products using PRIMARY`.
- The sequence row lock is per store, so checkouts in different stores never wait for each other.
- T05 shows the deadlock that unsorted locking causes and its absence with this order.

**Failure behaviour**:

| Situation                                               | Result                                                                                                                            | Written                                                                             |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Product missing, of another store, or inactive          | `409 PRODUCT_UNAVAILABLE {productId}`                                                                                             | nothing (ROLLBACK)                                                                  |
| Not enough stock                                        | `409 OUT_OF_STOCK {productId, requested, available}`                                                                              | nothing; the cart is kept                                                           |
| Payment declined (`simulate: "decline"`, dev/test only) | `402 PAYMENT_FAILED`                                                                                                              | nothing: the order, items, stock change and event written in step 6 are rolled back |
| Same key, same user and body, already committed         | `200` + header `Idempotent-Replayed: true` with the first order                                                                   | nothing                                                                             |
| Same key, different body or another user                | `422 IDEMPOTENCY_KEY_REUSED`                                                                                                      | nothing; another user's order is never shown                                        |
| Two concurrent requests with one key (double click)     | one `201`; the other waits on the product locks, then hits the key's PK (1062), rolls back and answers `200` with the first order | one order                                                                           |
| Deadlock / lock wait                                    | retried from BEGIN (up to 4 attempts), then `503 TX_CONFLICT`                                                                     | nothing                                                                             |
| A failed attempt                                        | no key is stored, so the client may retry with the same key                                                                       | —                                                                                   |

**Round trips**:

- Through the SSH tunnel every round trip costs ~100 ms. Statement by statement, the checkout would take 12 round trips (~1.2 s, over the 1 s target).
- So it runs on a separate small pool with `multipleStatements` and sends **5 round trips**: step 0; steps 1+2; steps 5–6; step 8; COMMIT.
- The cost of that choice: a multi-statement connection exists, but it is used only by `withTransaction({ batch: true })`, and every value is still a placeholder.
- `npm run measure:checkout` → `evidence/perf/checkout_*.txt` (p50/p95, db share from `Server-Timing`).

**Holding locks during payment**:

- The simulated authorisation runs while the product rows are locked, so a decline can roll back the order atomically.
- With a real payment provider this would be "authorise before, capture after commit, void on failure". That keeps the network call out of the lock window.
- For the simulated provider the lock window is unchanged.

## 2. Register (`POST /api/auth/register`)

`modules/auth/auth.service.ts`.

| Item                    | Detail                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Statements              | `SELECT store … WHERE slug = ?`, `SELECT` email taken in store (customers + users), `INSERT customers`, `INSERT users`                          |
| Isolation               | READ COMMITTED                                                                                                                                  |
| Invariant               | A customer and its login exist together or not at all. An email is used at most once per store.                                                 |
| Race                    | Two concurrent registrations of the same email: the `UNIQUE (store_id, email)` keys decide. The loser gets 1062 → ROLLBACK → `409 EMAIL_TAKEN`. |
| Outside the transaction | bcrypt (~100 ms) is hashed **before** BEGIN, so no lock is held while hashing                                                                   |

## 3. Stock adjustment (merchant, B6)

A single statement, atomic on its own:

`UPDATE products SET stock_qty = stock_qty + ? WHERE id = ? AND store_id = ? AND stock_qty + ? >= 0`

- With 0 rows affected the answer is "not found in your store" (404) or "would go below zero" (409).
- No read-then-write, so there is no lost update between two merchants' tabs.

## 4. Order status change, cancel and refund (merchant, B6)

| Item                | Detail                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Allowed transitions | pending→paid→fulfilled→shipped→delivered; pending/paid→cancelled; paid/fulfilled/shipped/delivered→refunded                                    |
| Locks               | `SELECT … FROM orders WHERE id = ? AND store_id = ? FOR UPDATE`, then the order's products `FOR UPDATE` in ascending id (the checkout's order) |
| Cancel / refund     | in one transaction: order status, payment status → `refunded`, stock restored per line                                                         |
| Invariant           | stock is restored exactly once (the status check under the order lock forbids a second cancel/refund)                                          |

## 5. Seed (db/schema/seed_users.ts)

- One transaction for all demo rows: tenant, store, products, customers, sequence row, and users.
- Every insert is `INSERT IGNORE` on its unique key, so a second run adds nothing, and a failure leaves nothing half-seeded.
