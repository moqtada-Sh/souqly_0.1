# Admin GMV report after X2 (replica + GTID guard) and B8 (upper bound) · 28 Dec 2026, 01:05–01:07 UTC

Regression run with `SHARDING_ENABLED=false`. Read-only (the report and the statements only read). API in process
(the app as `npm run dev` builds it), MySQL through the SSH tunnel (~100 ms per round trip), `DB_REPLICA_PORT=13307`,
`REPLICA_LAG_GUARD_S=1`. Replica `MemoryMax` had been lowered to 800M minutes before (no restart).

## B8: old statement (no upper bound) vs fixed (`AND o.created_at <= ?`), same window

Window 2026-08-14 00:00:00 .. 2026-09-12 23:59:59, primary, `souqly_app`.

| currency | before | after | rows only in "before" |
|---|---|---|---|
| ILS | 30 days, 107,156 orders, 13,721,025.38 | identical | none |
| EUR | 30 days, 47,211 orders, 6,168,777.37 | identical | none |
| INR | 30 days, 3,034 orders, 431,368.89 | identical | none |
| USD | 31 days, 17,062 orders, 2,223,221.70 | 30 days, 17,061 orders, 2,223,176.30 | 2026-12-18: 1 order, 45.40 |

The only change is the demo store's kept order `S201-00000001` (store 201 is USD, total 45.40, dated 18 Dec 2026),
which the old statement showed as a 31st day after the window's end. No order after the window exists in ILS, EUR
or INR.

Plan (`EXPLAIN FORMAT=TREE`, primary and replica, EUR): identical for both texts: stores scan → covering index lookup
on `idx_orders_store_created`; the fixed text only adds `o.created_at <= …` to the same filter. Timed on the replica,
EUR, 3 runs each, alternating: old 301 / 299 / 293 ms, new 303 / 303 / 297 ms (each with one ~100 ms round trip).

## Report through the API (`GET /api/admin/reports/daily?currency=…`, REPORT_ANCHOR 2026-09-12)

`ms` = the report statement as the route times it (GTID read on the primary + `WAIT_FOR_EXECUTED_GTID_SET` on the
replica + the statement on the replica); `total` = `Server-Timing: total` of the request (4 statements).

| call | readFrom | waitMs | ms | total ms |
|---|---|---|---|---|
| ILS, first call after the API start (cold) | replica, ok | 405.8 | 2413.9 | 2519.2 |
| EUR, first call | replica, ok | 101.7 | 948.2 | 1051.7 |
| INR, first call | replica, ok | 101.2 | 366.6 | 469.1 |
| ILS, warm | replica, ok | 104.7 | 746.7 | 866.9 |
| EUR, warm | replica, ok | 104.4 | 508.7 | 614.2 |
| INR, warm | replica, ok | 105.5 | 342.5 | 452.7 |

Same statement on both servers (`db/x2/compare-report.mts 2026-09-12 ILS`, twice): primary 524 / 537 ms, replica
525 / 561 ms, 30 days each, both at GTID `…:1-387`. The replica is not slower than the primary.

**Why the report is ~200 ms slower than in `evidence/frontend/timings.md` (19 Dec, before X2):** the read/write split
adds two round trips before the report statement: reading `@@global.gtid_executed` on the primary, and
`WAIT_FOR_EXECUTED_GTID_SET(?, 1)` on the replica (`waitMs` ≈ 100 ms, one tunnel round trip, when the replica is
already caught up). That is the price of never showing data older than the primary.

**Cold call:** the first ILS report after the API start took 2.4 s (over the 2 s target): the replica pool opens its
TLS connections (`waitMs` 405.8 ms instead of ~100) and the replica's buffer pool (512M) does not yet hold the ILS
stores' index pages. From the second call on it is under 1 s.
