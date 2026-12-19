-- T05 — a deadlock by hand, for the live check and the video (two DBeaver windows: Session A, Session B).
-- Store 201 (the demo store) only, two demo products:
--   60002 = DEMO-0001 (Demo Coffee Beans 1kg),  60003 = DEMO-0002 (Demo Olive Oil 750ml)
-- Read with locks only (SELECT … FOR UPDATE): nothing is changed, and every transaction ends with ROLLBACK.
--
-- Setup in DBeaver: open two SQL editors on the same connection (souqly_app is enough for A and B), each with its
-- own session ("Open separate connection for each editor" on, the default). Run ONE statement at a time
-- (Ctrl+Enter) in the order of the step numbers, switching windows as written. The SHOW ENGINE INNODB STATUS
-- step needs the PROCESS privilege: run it in a third editor connected as souqly_dba.
-- Do not run this between 00:15 and 01:00 UTC (the nightly backup).

-- ============================================================================================================
-- PART 1 — opposite lock order → deadlock
-- ============================================================================================================

-- 1  [Session A]
SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED;
-- 2  [Session A]
START TRANSACTION;
-- 3  [Session A]  note the id: it appears in the deadlock report as "MySQL thread id …"
SELECT CONNECTION_ID() AS session_a;

-- 4  [Session B]
SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED;
-- 5  [Session B]
START TRANSACTION;
-- 6  [Session B]
SELECT CONNECTION_ID() AS session_b;

-- 7  [Session A]  A locks DEMO-0001 → returns at once
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60002 FOR UPDATE;

-- 8  [Session B]  B locks DEMO-0002 → returns at once
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60003 FOR UPDATE;

-- 9  [Session A]  A now asks for DEMO-0002, which B holds → A WAITS (the query keeps running)
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60003 FOR UPDATE;

-- 10 [Session B]  B asks for DEMO-0001, which A holds → a cycle. InnoDB detects it immediately:
--                 one of the two gets  ERROR 1213 (40001): Deadlock found when trying to get lock; try restarting
--                 transaction  (that transaction is rolled back), and the other one's query returns.
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60002 FOR UPDATE;

-- 11 [Session A]
ROLLBACK;
-- 12 [Session B]
ROLLBACK;

-- 13 [souqly_dba editor]  the evidence: in the Status column, section "LATEST DETECTED DEADLOCK" shows
--     (1) TRANSACTION … MySQL thread id <session_a or b> … HOLDS THE LOCK(S) … WAITING FOR THIS LOCK …
--     (2) TRANSACTION … MySQL thread id <the other one> …
--     *** WE ROLL BACK TRANSACTION (n)
--     with the two SELECT … FOR UPDATE statements and the two rows (DEMO-0001 / DEMO-0002) in it.
SHOW ENGINE INNODB STATUS;

-- ============================================================================================================
-- PART 2 — the fix: the same lock order in both sessions (ascending id, like the checkout) → no deadlock
-- ============================================================================================================

-- 14 [Session A]
START TRANSACTION;
-- 15 [Session B]
START TRANSACTION;

-- 16 [Session A]  A locks DEMO-0001 (the lower id first) → returns at once
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60002 FOR UPDATE;

-- 17 [Session B]  B also starts with DEMO-0001 → B WAITS behind A (a wait, not a deadlock: no cycle is possible)
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60002 FOR UPDATE;

-- 18 [Session A]  A takes DEMO-0002 → returns at once (B holds nothing that A needs)
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60003 FOR UPDATE;

-- 19 [Session A]  A finishes → B's step 17 returns now
ROLLBACK;

-- 20 [Session B]  B takes DEMO-0002 → returns at once
SELECT id, sku, stock_qty FROM products WHERE store_id = 201 AND id = 60003 FOR UPDATE;

-- 21 [Session B]
ROLLBACK;

-- 22 [souqly_dba editor]  optional: LATEST DETECTED DEADLOCK still shows the deadlock of Part 1 (same time
--     stamp, same thread ids). Part 2 added none.
SHOW ENGINE INNODB STATUS;

-- The checkout does Part 2 in one statement: sql/checkout.ts LOCK_PRODUCTS
--   SELECT … FROM products FORCE INDEX (PRIMARY) WHERE id IN (?) AND store_id = ? ORDER BY id FOR UPDATE
-- Scripted version with counts and the captured report: cd backend && npm run t05:deadlock
