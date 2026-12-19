# Release and rollback (T09)

How a change reaches the course server, and how it is taken back. Three things are released separately and each has
its own way back: the **application** (backend + frontend), the **schema** (migrations), the **data** (only by restore).

## Versions

- Application: one version for backend and frontend, `MAJOR.MINOR.PATCH` in both `package.json` files, git tag
  `vX.Y.Z` on the release commit. MINOR for a feature, PATCH for a fix, MAJOR for a change that breaks the API
  contract in `docs/api.md`.
- Schema: the migration number. `db/schema/migrations/NNN_name.sql` and, for every change that can be undone,
  `NNN_name.down.sql`. Applied migrations are recorded in `shopdb_full.schema_migrations` with the SHA-256 of the file.
  A release note names both: "v0.2.0, schema at 018".

## Before a release

1. `npm run lint && npm test` in `backend/` and `frontend/`; the T05 scripts if transactions changed
   (`npm run t05:race`, `t05:deadlock`, `t05:isolation` on demo store 201).
2. `node db/schema/migrate.js status`: every applied file still has its recorded checksum (a changed file is
   reported as `changed` and blocks the release: an applied migration is never edited, a new one is added).
3. `node db/schema/migrate.js plan`: the SQL of the pending migrations, shown and approved before it runs (project rule).
4. Check the nightly dump is fresh (Grafana → *Last backup age* under 26 h). It is the way back for data.
5. Not between 00:15 and 01:00 UTC (the dump), and not during a recording.

## Release

1. Schema first, one migration at a time when it is an index or a large table (`migrate.js up --next --yes`),
   so a slow `ALTER` can be watched (Grafana → *Database*) and stopped. Every run is logged in `evidence/schema/`.
   Migrations are written to be compatible with the running app version (add a column / index before the code
   that uses it; drop only after the code that used it is gone).
2. Application: `git tag vX.Y.Z`, build (`npm run build` in `backend/`, `npm run build` in `frontend/`), restart
   the API. Smoke test: `GET /health/db`, a store page, a checkout on demo store 201 then `restoreDemo`.
3. Watch the dashboard for 15 minutes: p95 under 1 s, no 5xx, no new deadlocks. Any alert → roll back first,
   investigate after.

## Rollback

| What went wrong | Way back | Data loss |
|---|---|---|
| Application bug | Check out the previous tag, build, restart. The schema stays (migrations are backward compatible). | none |
| Last migration | `node db/schema/migrate.js down --yes` runs its `.down.sql` (shown first). One step at a time. | none for indexes; a `.down.sql` that drops a column drops its data, so such migrations ship without an automatic down and need a restore |
| Bad data written by a release or by hand | Point-in-time recovery into a scratch schema, then copy the right rows back in one transaction: `docs/backup-recovery.md` (Runbook → PITR), tested in `evidence/t07/`. | none up to the last copied binlog (RPO 15 min) |
| Server lost | Restore the newest dump + binlogs on a new server (`souqly-restore-drill.sh` steps), point the tunnel at it. | up to 15 min |

Never roll back by editing an applied migration, by `SET FOREIGN_KEY_CHECKS=0`, or by restoring over `shopdb_full`
directly: restores go to a scratch schema first and are compared before anything is copied back.

## After

Update `docs/api.md` if the contract changed, note the version and schema number in the master plan's session log,
and keep the migration evidence (`evidence/schema/`) with the release commit.
