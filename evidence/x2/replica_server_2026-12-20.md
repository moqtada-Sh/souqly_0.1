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

## R6 · replication on (auto position, SSL)

`CHANGE REPLICATION SOURCE TO … SOURCE_AUTO_POSITION = 1, SOURCE_SSL = 1; START REPLICA` from
`ops/replica/x2-source.local.sql` (password not displayed; file shredded on the server).

| Check | Result |
|---|---|
| `Replica_IO_Running` / `Replica_SQL_Running` | Yes / Yes |
| `Source_SSL_Allowed` | Yes |
| `Auto_Position` | 1 |
| `Seconds_Behind_Source` | 0 |
| `Last_IO_Error` / `Last_SQL_Error` | empty |
| `Replica_SQL_Running_State` | Replica has read all relay log; waiting for more updates |
| GTID | `Retrieved_Gtid_Set` empty (nothing written since the clone); `Executed_Gtid_Set` `48b0c255-…:1-13` = source `gtid_executed` |
| `SHOW REPLICAS` (source) | Server_Id 2, Port 0 (the replica has skip_networking until R7), Source_Id 1, Replica_UUID `26e9de14-fc46-11f1-8da5-92000a90608f` |
| TLS of the `souqly_repl` session (source) | host localhost, TLSv1.3, TLS_AES_128_GCM_SHA256 |
| memory | `available` 1.7Gi; `mysql` and `mysql-replica` both active |

Warnings in replica-error.log, both understood:
- **MY-010604**: relay log name derived from the host name (`db102-souqly-relay-bin`); a host rename would break it.
  Fixed in R7 with `relay_log = replica-relay-bin` in `replica.cnf` (safe: `relay_log_recovery = ON` and GTID auto
  position refetch whatever the old relay logs held).
- **MY-010897**: the replication user and password are stored in the connection metadata repository
  (`mysql.slave_master_info`, inside the replica's datadir, readable only by mysql/root). Expected with
  `CHANGE REPLICATION SOURCE … SOURCE_PASSWORD`; the alternative is `START REPLICA USER=… PASSWORD=…` on every start,
  which would break unattended restarts. In production: same, with the datadir encrypted at rest.

`SOURCE_SSL_VERIFY_SERVER_CERT` stays off: the certificate is the auto-generated self-signed one and the link is
127.0.0.1 on the same host. Between two hosts this needs a CA-signed certificate and verification (docs/replication.md,
"not HA").

## Health check after 4 days (24 Dec 2026, 21:40 UTC)

No restart, no intervention since R6 (20 Dec). Read by Moqtada on the server:

| Check | Result |
|---|---|
| services | `mysql` and `mysql-replica` both active |
| memory | `available` 1.7Gi (same as right after R6) |
| disk | 74G used, 71G available |
| replication | `Replica_IO_Running` Yes, `Replica_SQL_Running` Yes, `Seconds_Behind_Source` 0, no IO/SQL error |
| GTID | replica `Executed_Gtid_Set` = source `gtid_executed` = `48b0c255-…:1-13` (no application writes in 4 days) |
| backups | binlog copy OK every 15 min; last 21:30:14 UTC, `open=binlog.000825`, total 3.2G |

The IO thread stayed connected for 4 days over TLS on loopback; the replica's 512M buffer pool and the 1200M
MemoryMax held (no OOM, `available` unchanged). The binlog count (825) grows by 4 an hour from the copy's
`FLUSH BINARY LOGS`; the total stays 3.2G because the copied binlogs are small and old ones are pruned by retention.
