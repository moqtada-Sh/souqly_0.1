# X1 step 3: admin GMV report, flag off vs flag on (all stores on shard 0)

Run 2026-12-28 ~02:55 UTC, after commit 7af24c4. Same script for both: admin login, then
`GET /api/admin/reports/daily?currency=` ILS, ILS, EUR, INR, ILS. Two rounds, flag off then flag on, back to back.
`ms` = client time through the tunnel. With the flag on, `waitMs` is shard 0's GTID guard wait and `shard1ms` is the
time of shard 1's part (it runs in parallel with shard 0's part).

## Numbers (identical in every run)

| Currency | Orders | GMV |
|---|---:|---:|
| ILS | 107,156 | 13,721,025.38 |
| EUR | 47,211 | 6,168,777.37 |
| INR | 3,034 | 431,368.89 |

## Where it was read

- Flag off: `{"target":"replica","reason":"ok","waitMs":~100}`.
- Flag on: `{"target":"shards:0,1","reason":"scatter_gather","waitMs":~100,"shards":[{"shard":0,"target":"replica","reason":"ok",...},{"shard":1,"target":"primary","reason":"not_configured",...}]}`.
  Shard 0 still reads the replica behind the GTID guard. Shard 1 has no replica and reads its primary (see the report's
  Limitations).

## Timings (ms, client)

| Call | Off r1 | On r1 | Off r2 | On r2 | shard1ms (on r1 / r2) |
|---|---:|---:|---:|---:|---:|
| ILS (first, cold guard) | 1042.1 | 1020.0 | 1041.7 | 1030.2 | 631.7 / 643.1 (new TLS connection) |
| ILS | 726.0 | 737.6 | 722.3 | 711.6 | 99.0 / 99.9 |
| EUR | 535.8 | 536.8 | 522.0 | 518.6 | 104.6 / 109.0 |
| INR | 331.2 | 331.2 | 365.3 | 333.6 | 99.8 / 101.6 |
| ILS | 719.7 | 709.0 | 747.7 | 725.5 | 102.7 / 101.1 |

Shard 1 owns no store, so its part is one round trip (~100 ms) and runs in parallel with shard 0's part: it adds
no visible time and does not change the numbers.
