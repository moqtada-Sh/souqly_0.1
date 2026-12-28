# X1 · local rehearsal of the store move (28 Dec 2026, 02:00–02:10 UTC)

**Setup** (`db/x1/rehearsal/setup.mts`): two MySQL 8.4 containers on the laptop, shard 0 on 33306 and shard 1 on 33307.
- **Shard 0:** final schema plus migrations 020/021. Tenants, stores, and the rows of stores 201 and 200 were copied
  read-only from the course server.
- **Shard 1:** `db/x1/shard1_schema.sql` plus reference copies.
- **Users:** the same users and grants as on the server.
- **API:** the real API with `SHARDING_ENABLED=true` on port 4100 against the two containers, directory TTL 30 s.
  Rate limits were raised for the rehearsal only.
- **Driver** (`db/x1/drive.mts`): 3 demo shoppers doing real HTTP checkouts. After a 503 each shopper retries with the
  same `Idempotency-Key`.
- **Check after every scenario** (`db/x1/rehearsal/check.mts`):
  - directory and both fence rows;
  - gap-free numbering on the owning shard;
  - every successful checkout is on the owning shard with the same id;
  - orders before + orders created = orders after;
  - the source copy is contained in the target.

## Results

| Scenario | Driver | 503 (code, Retry-After) | Longest time without a checkout | Check |
|---|---|---|---|---|
| failure after `incoming`, then `--rollback` | 75 orders, 0 duplicates | 0 | 575 ms | OK: shard 0, 76/76/77 gap-free, 75/75 found |
| failure after `copy`, then `--rollback` | 75, 0 | 0 | 562 ms | OK: 151/151/152, 75/75 |
| failure after `freeze`, then `--rollback` (~4 s frozen) | 51, 0 | 12 `STORE_MIGRATING`, **0/12** | 4650 ms | OK: 202/202/203, 51/51 |
| failure after `delta`, then `--rollback` | 48, 0 | 15, **0/15** | 5793 ms | OK: 250/250/251, 48/48 |
| failure after `verify`, then `--rollback` | 48, 0 | 15, **0/15** | 5659 ms | OK: 298/298/299, 48/48 |
| **full move 201 → shard 1** under load | 135, 0 | 0 (freeze 184 ms fell between checkouts) | 582 ms | OK: shard 1, 433/433/434, 135/135; source copy (328) all on target |
| **move 200 → shard 1** (real store, reads only) | – | – | – | GMV EUR before = after: 21 days, 32 orders, 3,645.86 (scatter-gather); merchant200 + customer login 200 |
| **stale cache**: move 201 with `--no-publish`, freeze held 3 s | 102, 0 | 9 `STORE_MIGRATING`, **0/9** | 3730 ms | OK: shard 1, 133/133/134, 102/102; fence rejects `migrating` +9, `moved` +1 (then invalidate + retry → shard 1) |
| real crash in the delta (bug 4), then `--rollback` | – | – | – | OK: back on shard 0, 31/31/32 gap-free, target cleaned |

The 503 windows in the stop-after scenarios are the simulated failures: about 3 s of `sleep` plus the rollback. A real
move froze for 184 ms (201) and 237 ms (200). New rows on shard 1 got ids from `1000000000000` (105 orders, 210 events
in the full-move run).

## Bugs the rehearsal found (all fixed in `db/x1/move-store.mts` before any server run)
1. **JSON columns.** mysql2 parses `events.properties` into an object, and the INSERT then sent `'[object Object]'`.
   Fix: JSON is read and written as text (`typeCast`).
2. **Bulk copy had no snapshot.** A checkout between the `orders` and `order_items` copies would give items without
   their order (FK). Fix: one `START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY` for the whole copy, and another
   for delta + verify.
3. **The delta deleted a whole changed range before copying it again.** Every checkout changes `products.stock_qty`,
   so deleting such a range under its order_items breaks `fk_items_product`. Fix: upsert changed and new rows
   (parents first), then delete only rows the source no longer has (children first).
4. **The delta assumed an `id` key.** It failed on `store_order_seq` (PK `store_id`) in the stale-cache run
   (`move_201_2026-12-28T02-06-51_rehearsal.md`). Fix: keys compared by the table's real primary key.
5. **Guards added.** Moving back to shard 0 is refused once the store has ids ≥ 10¹² (they would push shard 0's
   AUTO_INCREMENT into shard 1's range, §7). An upsert is refused if an id on the target belongs to another store.

## Found in the API (backend change, shown for approval, not applied)
- **No `Retry-After` on `STORE_MIGRATING` / `STORE_MOVED` / `SHARD_UNAVAILABLE`:** 0 of 36 such 503s carried it. The
  driver fell back to 1 s.
- **Cart add is not safe to retry during a freeze.** `POST /api/cart/items` changes the Redis cart and then writes the
  `add_to_cart` event row. When the event is refused (503), the cart has already changed, so a client that retries
  adds the item again. The driver hit `QTY_LIMIT` (99) this way. The driver now uses `PATCH qty=1`, which is
  idempotent.

## Files
- driver runs: `drive_2026-12-28T02-0*_rehearsal_*.json/.md`
- mover logs: `move_20{0,1}_2026-12-28T02-0*_rehearsal.md`, rollbacks: `*_rollback_rehearsal.md`

## Re-run after the API fixes (02:19 UTC, commit 005db3b)
Full move of 201 with the freeze held 3 s, 3 shoppers checking out (`drive_2026-12-28T02-19-*_rehearsal_retry_after.md`):
- **Retry-After:** present on **9/9** `STORE_MIGRATING` answers (value 1). The first success after the freeze came
  on shard 1, 194 ms after the flip.
- **Orders:** 90/90 on shard 1 with the same id; 1 + 90 = 91, gap-free; the source copy (25 orders) is entirely on
  the target. Result OK.
- **Cart add during the freeze** (`POST /api/cart/items` by another shopper): **201**, cart quantity 0 → 1 (exactly
  once); checkout in the same moment: 503 `STORE_MIGRATING`, `Retry-After: 1`. The API logged
  "cart event dropped during a store move" 4 times (the dropped analytics rows).
