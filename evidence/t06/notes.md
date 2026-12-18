# T06 — partitioning events: what was done and what it showed (18 Dec 2026)

## Steps (all approved one by one)
| step | what | result | evidence |
|---|---|---|---|
| 015 | CREATE TABLE events_p, RANGE COLUMNS(occurred_at), 32 monthly partitions + pmax, PK (id, occurred_at) | 353 ms | schema/migrate_up_2026-12-18T17-54-20.txt |
| copy | db/t06/copy-events.js --yes: 220 chunks × 200K ids, READ COMMITTED (no shared locks on events), resumable | 43,999,992 rows in 367 s | t06/copy_*.txt |
| verify | per month: COUNT, SUM(id), BIT_XOR(CRC32 of all 12 columns), events vs events_p | 26/26 months equal | t06/verify_2026-12-18T18-08-22.md |
| space | df before / after the copy | 116G → 105G free (−11G: events_p 4.4 GB + binlog 3.2 GB + its /backup copy 3.2 GB) | t06/space_df_*.txt |
| 016 | the two T02 events indexes on events_p, INPLACE/LOCK=NONE, innodb_tmpdir on disk | 123.2 s; time-boxed FILE grant 19:09 → 19:15 UTC | schema/privileges_003_timeboxed_016_2026-12-18.txt, t02/alter_016_* |
| 017 | LOCK both WRITE → catch-up (id > copied max) → RENAME both in one statement → UNLOCK; lock_wait_timeout 10 s | lock held ≈ 0.85 s (mostly round trips), catch-up 0 rows | schema/migrate_up_2026-12-18T19-16-43.txt |
| after | ANALYZE TABLE events; SHOW CREATE TABLE: partitioned, 33 partitions, both indexes; backend tests 200 passed / 3 skipped | OK | this file |

events_old (the unpartitioned table) is kept until after submission (D4) and skipped by the nightly dump.

## Speed: events_old (unpartitioned) vs events (partitioned)
Same statements, same arguments, same two secondary indexes on both tables; server time (performance_schema).

| query | events_old | events | partitions read | evidence |
|---|---|---|---|---|
| **platform report, one month** (`event_type, COUNT(*)` for June 2026, no store filter) | 25.7 s cold · **7.24 s** warm · 44.0M rows examined | 1.72 s cold · **1.18 s** warm · 2.15M rows | **1 of 33** (p2026_06) | measure_month_2026-12-18T19-28-03.md |
| dash_funnel, store 1 / store 12 (last 7 days) | 45.5 / 12.5 ms | 42.0 / 17.6 ms | 8 of 33 | measure_swap_*.md |
| recently_viewed (no date filter) | 0.75 ms | 1.84 ms | 33 of 33 | measure_swap_*.md |
| recently_viewed + 90-day filter (variant) | 0.80 ms | 0.93 ms | 11 of 33 | measure_swap_*.md |

- **Where partitioning wins: date-bounded reads that no index narrows.** The monthly report has no store filter
  and no index starts with occurred_at, so on events_old the optimizer reads the whole covering index
  idx_events_store_occurred (44M entries). On events it prunes to the month's partition and reads 2.15M entries:
  **6.1× faster warm, 15× cold**, identical results (checked in the run).
- **Where it does not: reads an index already narrows.** The funnel's index (store_id, occurred_at, …) already
  limits the read to the store's dates; pruning to 8 partitions changes nothing beyond run-to-run noise.
- **Where it costs: reads that do not filter on the partition key.** recently_viewed probes all 33 partitions
  (one index lookup each): +1 ms. The accepted trade-off; the endpoint stays far below its target.

### 90-day filter for recently_viewed — measured, REJECTED (decision 18 Dec)
Proposal: `AND occurred_at >= ?` (the store's data anchor − 90 days, passed as a literal so the optimizer
prunes). Measured above: 1.84 → 0.93 ms, 11 of 33 partitions. Not adopted, because:
- the gain is −0.9 ms of server time, but the anchor needs one more statement
  (`SELECT MAX(created_at) FROM orders WHERE store_id = ?`: 0.4 ms on the server plus a full network round trip,
  ≈ 100 ms through the tunnel), so the endpoint would get slower, not faster;
- it changes the result: customer 585450 of store 10 gets 6 products instead of 10 (older views drop out);
- the pruning it would show is already demonstrated by the monthly report and by EXPLAIN.
db/t01/queries.js and the app keep the T01 text. The variant stays in db/t06/measure.js as evidence.

## Partition maintenance (operations a monthly job would run)
- **Add next month — migration 018**: `REORGANIZE PARTITION pmax INTO (p2027_04, pmax)`. pmax was empty, so 0 rows
  moved; 173 ms round trip. EXPLAIN for April 2027: `pmax` before, `p2027_04` after. Now 34 partitions.
  (add_partition_018.txt)
- **Archive the oldest month — EXCHANGE PARTITION demo** (db/t06/partition-exchange.js, exchange_*.txt):
  p2024_08 (75 rows) ⇄ an empty non-partitioned copy (`CREATE TABLE … LIKE events` + `REMOVE PARTITIONING`).
  Out: **31.5 ms** server time — partition 0 rows, archive 75 rows with the same CRC. Back: **25.6 ms** — partition
  75 rows, same count and CRC as before, archive 0. Archive table dropped; the data ends exactly as it started.
  - **Cost, precisely:** the swap itself is metadata (the two tablespaces change owner, no row is copied). But
    `WITH VALIDATION`, the default, first reads every row of the table being swapped in and checks it fits the
    partition's range, so it is **O(rows of that table)**. Going out, the archive is empty: nothing to check.
    Coming back, it holds the month: that EXCHANGE pays a scan of the month (75 rows here, too few to see; a
    real month of ~2M rows would pay about a partition scan, ≈ 1 s by the report above).
  - `WITHOUT VALIDATION` skips the check and makes both directions metadata only. It is safe only when the rows'
    origin is certain (e.g. the table was filled from this very partition and nobody wrote to it since): a
    row outside the range would then sit in the wrong partition and be missed by pruned queries.
  - Retention in production = EXCHANGE out → keep/dump the archive table → DROP it, then `DROP PARTITION` the
    now-empty month (metadata) — instead of a multi-million-row DELETE (long transaction, huge binlog, purge lag).

## T06 conclusion
events (44M rows, 4.2 GB) is partitioned by month on occurred_at, built offline next to the live table, copied
in 6 minutes without blocking the app, verified row-for-row per month, and swapped in under a second with no
lost row. With the T02 indexes, the app's own events queries are unchanged (funnel) or ~1 ms slower
(recently_viewed, all partitions). The gains are for date-bounded work no index covers (monthly platform report:
7.2 s → 1.2 s) and for operations: adding, archiving and dropping a month are metadata operations.
events_old stays until after submission (D4) and is not in the nightly dump.
