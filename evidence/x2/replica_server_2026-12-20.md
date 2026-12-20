# X2 replica on the server: R5 onwards (20 Dec 2026)

Earlier steps (GTID online R1, backup R1.7, drill R2, users R3, empty replica R4): `gtid_online_2026-12-19.md`.
Commands and rollback: `docs/replication.md`.

## Incident before R5: the souqly_clone password was displayed (≈07:40 UTC)

While the clone SQL was being shown with its password masked, a second masking attempt parsed quoted literals, and an
apostrophe in a comment ("replica's") shifted the pairing: the `souqly_clone` password was printed in the working
session. The first attempt had refused to print (its assert worked).

- Exposure: `souqly_clone@localhost`, REQUIRE SSL, MAX_USER_CONNECTIONS 2, BACKUP_ADMIN only; reachable only from the
  server itself (MySQL listens on 127.0.0.1). Created in R3, not used yet.
- Fix: new 32-character password generated straight into `ops/replica/x2-clone.local.sql`, plus
  `x2-rotate-clone.local.sql` (`ALTER USER … IDENTIFIED BY …`), neither displayed. Run on the source as R5.0, before
  the clone. The old password was never used for anything.
- Prevention: masking now replaces every 32-character `[A-Za-z0-9]` token (no quote parsing) and asserts no token of
  16+ such characters is left before printing.

## R5.0 · password changed

`sudo mysql --table < /tmp/x2-rotate.sql && shred -u /tmp/x2-rotate.sql`: ALTER USER applied, file removed.

## R5 · CLONE INSTANCE

| | |
|---|---|
| start / end | 07:53:10 → 07:54:03 UTC (**53 s**) |
| FILE COPY | 20,446 MB |
| stages | DROP DATA, FILE COPY, PAGE COPY, REDO COPY, FILE SYNC, RESTART, RECOVERY: all Completed |
| end of the session | ERROR 3707 "Restart server failed (mysqld is not managed by supervisor process)" |
| replica back | `sudo systemctl start mysql-replica` → active (running) since 07:57:39 UTC |
| replica | server_uuid `26e9de14-fc46-11f1-8da5-92000a90608f` (≠ source), server_id 2, super_read_only 1, read_only 1 |
| GTID | replica `gtid_executed` = `48b0c255-e6b7-11f1-94ec-92000a90608f:1-13` = source's at the same moment |
| disk | `/var/lib/mysql-replica` 21G |
| memory | `available` 1.7Gi after the replica restarted |
| replica-error.log | expected warnings (empty root password before the clone, self-signed CA, "Clone removing all user data" started/finished) and ERROR MY-013462 "Clone shutting down server as RESTART failed" (the 3707 above) |
| production | `mysql` active throughout |

### Finding: the automatic restart did not happen on the server

The local rehearsal restarted by itself with `Type=notify`; on the server the clone ended with 3707 although the unit
is `Type=notify`. mysqld decides whether it is "managed by a supervisor" from the `MYSQLD_PARENT_PID` environment
variable (set by mysqld_safe; MySQL's own systemd units set `MYSQLD_PARENT_PID=1`), not from the unit type, so the
rehearsal container most likely passed for another reason. Effect: none on the data (the clone is complete and
recovered); the replica only needs `systemctl start` after the clone. The runbook now says so. Adding
`Environment=MYSQLD_PARENT_PID=1` to `mysql-replica.service` is the likely fix, to be proved before it is relied on.
