# T05 — concurrency evidence (store 201)

All writes go to the demo store (id 201). Each run is wrapped in `snapshotDemo` → … → `restoreDemo` + `assertGapFree`,
also when it fails. The kept demo order `S201-00000001` is checked before and after (same row, `fulfilled`). The
scripts refuse to start between 00:15 and 01:00 UTC (the nightly backup). Write-up: `docs/transactions.md` §6.

## Live (video / live check)

| command (from `backend/`) | what it shows | time | live result |
|---|---|---|---|
| `npm run t05:race` | 50 buyers, 20 units of DEMO-0010, real checkout | ~20 s | ok 20 · 409 30 · stock 0 · gap-free · 0 deadlocks · retries (1205) · 0 gave up · PASS |
| `npm run t05:deadlock` | opposite vs fixed lock order, retry, real checkout; INNODB STATUS captured | ~30 s | phase 1: 5 / 5 deadlocks · phase 2: 0 · phase 3: all commit · phase 4: 0 · PASS |
| `npm run t05:isolation` | checkout RC vs RR; naive read-modify-write RC / RR / SERIALIZABLE | ~50 s | a: PASS at both levels · b: RC/RR oversold, SERIALIZABLE deadlock storm |
| `npm run t05:isolation -- --part a` / `--part b` | one part only | ~30 s / ~25 s | |
| `db/t05/deadlock-live.sql` in two DBeaver sessions | the deadlock by hand, then the fixed order | ~2 min | step 10: ERROR 1213; step 13: LATEST DETECTED DEADLOCK; part 2: a wait, no error |

Every script ends by printing its result table and writes `<name>_<UTC time>.md` (the table plus an explanation)
and `.json` (raw numbers) here.

## Evidence runs (19 Dec 2026, ~12:15 UTC)

| file | run |
|---|---|
| `race_2026-12-19T12-19-07.md` | `npm run t05:race -- --runs 3`: PASS ×3 (20 / 30 / stock 0, numbers 00000002–00000021) |
| `deadlock_2026-12-19T12-17-13.md` | `npm run t05:deadlock -- --pairs 20`: 20 / 20 deadlocks, then 0 / 0 / 0, with the INNODB STATUS excerpt |
| `deadlock_2026-12-19T12-19-43.md` | the live default (5 pairs): same pattern |
| `isolation_2026-12-19T12-18-06.md` | both parts |

## Repeat runs (19 Dec 2026, 21:41–21:51 UTC)

The race and the deadlock scripts were run again **11 times each**, one after another, about a minute apart
(`npm run t05:race -- --runs 1`, `npm run t05:deadlock`, default 5 pairs). **All 11 gave the same result:**
- race: PASS every time, 20 sold, 30 × 409, stock 0, 0 gave up, numbers consecutive and gap-free, restored gap-free;
- deadlock: every time 5 / 5 deadlocks with the opposite order, 0 with the fixed order, 0 with the real checkout,
  and every pair committed with the retry.

Only the last run of each is kept: `race_2026-12-19T21-51-18.{md,json}`, `deadlock_2026-12-19T21-51-46.{md,json}`.
The other 10 of each were identical and were removed before submission (28 Dec), after this summary was written.

## The tunnel, next to every number

The database is behind an SSH tunnel: each run measures the round trip, 101–107 ms (median of 7 `SELECT 1`).
- Every statement pays it, so a transaction keeps its locks for several round trips.
- This widens the race window: in the naive test, everyone reads before anyone writes.
- It also lengthens the waits: checkout p50 3–4 s while 50 buyers queue on one row, and the 5 s lock-wait retries.
- Correctness is not affected. The locks decide the outcome, and the same locks give the same result at any speed.
- On a local database the times would shrink. The counts (20 / 30 / stock 0, deadlock or not) would be the same.

## Isolation is internal

`checkout(input, { isolation })` is a second, internal argument, used only by `t05:isolation`. POST /api/checkout
never passes it, and its zod body has no such field: unknown keys are stripped. The test
`backend/tests/cart-checkout.test.ts` → *"isolation is internal"* sends `"isolation": "SERIALIZABLE"` in the HTTP
body and checks that the committed checkout ran READ COMMITTED (the `checkout_committed` log line carries the level).
