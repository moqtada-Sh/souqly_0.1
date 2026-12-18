# T02 — decisions and candidates not built

- **products FULLTEXT (title): postponed to X3 (D3, decided 18 Dec).**
  - Marketplace search is 40 ms server time (T01-final rank 9). It already meets the < 2 s target.
  - A FULLTEXT index needs the statement rewritten to `MATCH … AGAINST`. That changes the meaning: whole words instead of substrings,
    a minimum token size, and stopwords.
  - The bonus path X3 (Elasticsearch) addresses relevance properly. If X3 is not reached, FULLTEXT is the fallback.
- **UNIQUE orders (store_id, order_number): duplicate check done 18 Dec.**
  - 0 duplicated pairs; every order number matches `S<3-digit store>-<8-digit seq>` with the right store.
  - The check was a full scan with GROUP BY: 31.1 s.
  - Integrity key (T03 rule 2: candidate key per tenant). Proposed as migration 011.
- **session_events:** no endpoint (no tenant predicate in the T01 text); not indexed.

## 012 — why `(store_id, created_at)` is not redundant next to `(store_id, created_at, status, total)`
An index that is a prefix of another index usually counts as redundant: `(a, b)` next to `(a, b, c, d)`. Here it is not,
because of how InnoDB builds a secondary index.

**Every InnoDB secondary index ends with the primary key.** The leaf entries are sorted by the declared columns, then by
`id`, and `id` is how a row is found in the clustered index. So the two indexes are really:

| index | real entry order |
|---|---|
| idx_orders_store_created | (store_id, created_at, status, total, **id**) |
| idx_orders_store_newest (012) | (store_id, created_at, **id**) |

`GET /api/merchant/orders` without a status filter needs a stable keyset page:

```sql
WHERE store_id = ? ORDER BY created_at DESC, id DESC LIMIT 50
```

- **In `idx_orders_store_newest`** the entries of one store are already in `(created_at, id)` order. MySQL reads the last 50 entries
  backwards and stops (`Index lookup on orders using idx_orders_store_newest (store_id=1) (reverse)`: 50 rows, 1.5 ms).
- **In `idx_orders_store_created`**, inside equal `created_at` values the entries are ordered by `status, total` first, and only
  then by `id`. The index order is therefore not the `(created_at, id)` order the statement asks for. MySQL has to read every
  order of the store and filesort them: store 1 read 719,360 rows (1,025 ms), store 12 took 3.66 s cold.
- `created_at` has many ties (seeded data, several orders per second in big stores), so the `id` tie-breaker is needed for
  pages that neither repeat nor skip rows.

**What 012 did:**
- It replaced `fk_orders_store (store_id)` with `idx_orders_store_newest (store_id, created_at)` in one online ALTER (7.8 s).
- The FK constraint `fk_orders_store` stays (checked with SHOW CREATE TABLE after the run). It is now backed by any of the five
  indexes that start with `store_id`.
- The number of indexes on `orders` is unchanged, so the write cost did not change (insert 0.536 → 0.543 ms median).
- Storage: +28 MB net.

**What depended on fk_orders_store** was `merchant.STORE_ANCHOR` (`ORDER BY id DESC LIMIT 1` inside the store). It now reads
`MAX(created_at)`, answered from the end of idx_orders_store_created without reading a row. That is also the right meaning:
the newest order by time.

## 009 + 013 — order_items covering index: first reading (WRONG, corrected below)
- **009** added `(order_id, product_id, quantity, line_total)`, +597 MB. The optimizer kept the narrower `fk_items_order`: 1.0×.
- **013** dropped `fk_items_order`, −299 MB. Now the covering index is used, but top products stays at ~240 ms for store 1.
  After 004 the cost is product lookups + aggregation, not order_items.
- **Net:** +298 MB of index on a 13M-row table, and one wider index entry per item insert, for no measurable query gain.
  - Options: keep it (the FK is served, and inserts are slightly cheaper than with two indexes); or revert to the T01 state
    (drop idx_items_order_product, re-add `(order_id)`: −298 MB).
  - The real fix for top products is a summary (product sales per store per day), outside T02.

## 009 + 013 — correction, and the revert (014)
**What went wrong in the first reading.** The first reading compared "before 013" (241 ms) with "after 013" (244 ms). Both runs
already used the covering index.
- 009's after phase (347 ms) still used `fk_items_order`.
- Between that run and 013's before phase, the optimizer's choice flipped to `idx_items_order_product`, with both indexes present.
- Each bench phase starts with `ANALYZE TABLE` (storage step). InnoDB samples random pages for it
  (innodb_stats_persistent_sample_pages), so the statistics move a little each time.
- The likely cause is that the two cost estimates are close and the re-sampled statistics moved them. That is not proven. What
  is proven is the plan of every run, saved by the bench:

| run | `order_items` accessed through | store 1 top products (median, warm) |
|---|---|---|
| 009 before (T01 indexes) | fk_items_order | 364 ms |
| 009 after (both, stale stats) | fk_items_order | 347 ms |
| 013 before (both, fresh stats) | **idx_items_order_product** (covering) | 241 ms |
| 013 after (covering only) | **idx_items_order_product** | 244 ms |
| 014 before (= 013 after) | **idx_items_order_product** | 244 ms |
| 014 after (revert: T01 indexes) | fk_items_order | 329 ms; 352 ms in 10 warm runs a few minutes later |

**Real effect of the covering index:** store 1 about −110 ms (~30 %); store 12 82 → 41 ms. The cost is +298 MB net. The order_items
insert cost is the same either way: 0.428 vs 0.434 ms median, one secondary index on order_id in both states.

**Revert 014 (applied 18 Dec):**
- `ADD INDEX fk_items_order (order_id)` took 12.8 s online. It ran first, so the FK was always backed by an index.
- `DROP INDEX idx_items_order_product` took 0.13 s.
- order_items index_length went 1,135 → 879 MB (−256 MB).
- `SHOW CREATE TABLE` shows both FK constraints in place.
- No FILE privilege was needed: the ~0.3 GB sort fit in the /tmp tmpfs.

**Lessons for the method:**
- Read the plan of every run, not only the timing.
- When two indexes compete for the same access, the optimizer can switch between runs. Compare plans before attributing a
  speed-up to an index.

**Decision (18 Dec): keep the revert — a deliberate trade-off.**
- The covering index buys about −110 ms (~30 %) on one dashboard block (top products, store 1).
- It costs +298 MB of index on order_items (13.2M rows), on a 4 GB buffer pool that already holds the T02 indexes.
- The dashboard is not the bottleneck: its p95 in the full load test after T02 was 486 ms, against a 2 s target.
- So the gain does not pay for the space and buffer-pool pressure. Inserts are not a factor (same cost either way).
- If the top-products block ever becomes the slowest part of a page that misses its target, rebuilding it is one
  migration (009's DDL, then 013's drop); the measurements above are the before/after for it.
