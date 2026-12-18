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

## Speed: events_old vs events, same statements, arguments and indexes
See measure_swap_2026-12-18T19-19-57.md. In short (server time, medians):
- dash_funnel (last 7 days of a store): the same on both (store 1 ≈ 42–60 ms, store 12 ≈ 12–18 ms, run-to-run noise
  larger than the difference). EXPLAIN keeps 8 of 33 partitions (p2026_09 … pmax), but the index
  (store_id, occurred_at, event_type) already limited the read to those dates, so pruning adds nothing here.
- recently_viewed (no date filter): 0.7 → 1.7–1.8 ms. It reads all 33 partitions (one index lookup in each),
  the expected cost of partitioning by a column the query does not filter on.
- recently_viewed with a 90-day filter (proposal, not adopted yet): 0.9 ms, 11 of 33 partitions.

**Conclusion.** With the T02 indexes in place, partitioning does not make these reads faster; its value is
operational: a month is added (REORGANIZE pmax), archived (EXCHANGE PARTITION) or dropped (DROP PARTITION) as a
metadata operation instead of a multi-million-row DELETE, and queries bounded by date read only their months.
