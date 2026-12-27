# D5 · MySQL passwords of souqly_app and souqly_dba rotated (27 Dec 2026, 23:41 UTC)

The old passwords were 3 and 4 characters. New: 48 hex characters each (`openssl rand -hex 24`, 192 bits), generated
by Moqtada in WSL straight into `backend/.env` / `db/.env` as `*_NEW` lines (bash builtin `printf`: in no argv, the
shell history holds only the command). No value appears in any output, log, command line or committed file.

**Before** (server, by Moqtada): one account each, `souqly_app@localhost` (password set 2026-12-14 02:04:50) and
`souqly_dba@localhost` (2026-12-14 00:58:30), `caching_sha2_password`; `general_log` 0, `slow_query_log` 0 (no
statement text logged). Policy (read-only): `password_require_current` OFF, no `validate_password`, no history.
Users of the two accounts: `backend/.env` (API pools incl. the replica pool, tests, backend/scripts, db/t05, db/x3,
db/x2/lag, db/t07) and `db/.env` (db/lib.js scripts, db/x2, migrations). Not affected: souqly_monitor (exporters),
souqly_backup (nightly dump, binlog copy), souqly_repl, ES/Kibana users, Grafana, off-site copy (SSH).

**How** (`db/d5/rotate-passwords.mts`, from the laptop through the tunnel, TLS): each account changes its own password,
`ALTER USER CURRENT_USER() IDENTIFIED BY ? REPLACE ?` (REPLACE makes the server verify the old one). The binlog and the
replica get the hash only. The .env line is rewritten only after both servers accept the new password and refuse the
old one.

**Run** (dry run 23:40:58, apply 23:41:39–23:41:57 UTC):

| Account | Primary | Replica (after `WAIT_FOR_EXECUTED_GTID_SET`) | .env |
|---|---|---|---|
| souqly_app | ALTER done; new logs in as `souqly_app@localhost`; old refused | GTID `:1-221` applied; new logs in; old refused | `DB_PASSWORD` replaced, `_NEW` removed |
| souqly_dba | ALTER done; new logs in as `souqly_dba@localhost`; old refused | GTID `:1-222` applied; new logs in; old refused | `DBA_PASSWORD` replaced, `_NEW` removed |

The dry run's "tracked files holding the old value" for souqly_app (4 files) were checked with the value masked: the
old password was a common word that is also an enum value and a variable name (`device` enum, timing labels, API
docs), not a credential. souqly_dba: none.

**Checks after** (23:42–23:43 UTC)

| Check | Result |
|---|---|
| `backend/scripts/db-ping.ts` (app) | `souqly_app@localhost`, shopdb_full |
| `db/check-connections.js` (dba) | connected, grants listed |
| API restarted, `/health` | ok |
| admin login + `GET /api/admin/reports/daily` | 200, `readFrom {"target":"replica","reason":"ok"}`, 507 ms (warm) |
| `db/x2/lag.mts`: 40 + 15 checkouts on store 201 | lag p50 3.8 ms, p95 10 ms, max 51.5 ms; `Seconds_Behind_Source` 0; restored gap-free, S201-00000001 kept (`evidence/x2/lag_2026-12-27T23-43-29.md`) |
| `db/x2/compare-demo.mts` | primary = replica on every row, GTID `:1-285` both; `assertGapFree` passed |
| leak check | new values only in the two git-ignored .env files: 0 tracked files contain them, no `_NEW` line or temp file left |

Left to the owner: DBeaver connections (updated by hand).
