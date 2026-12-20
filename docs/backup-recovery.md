# Backup and recovery (T07)

Server `db102-souqly` · MySQL 8.4.13 · schema `shopdb_full`. The schema is 7.6 GiB of data and indexes; 4.1 GiB of
that is `events`. Scripts: `ops/backup/` (adapted from the DB102 kit in `ops/backup/kit-reference/`). Evidence:
`evidence/t07/`.

## What runs, and why

| Job                       | When (server clock = UTC)                        | What                                                                                                                                                                                                                                                                                            | Why                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `souqly-backup.sh`        | daily 00:30 UTC (02:30 local, the quietest hour) | `mysqldump --single-transaction --source-data=2 --routines --events --triggers --hex-blob shopdb_full \| gzip` → `/backup/dumps/`. Verified with `gzip -t`, the `Dump completed` trailer, `.sha256`, and `.info` (binlog file/position, size, duration). Keeps 7 days. Skips `events_old` (`--ignore-table`, T06/D4: the pre-partitioning copy kept until after submission). Ends with a binlog copy. | A consistent full copy without stopping the app. `--single-transaction` reads one InnoDB snapshot. `--source-data=2` records the binlog position of that snapshot, where point-in-time recovery starts. |
| `souqly-binlog-copy.sh`   | every 15 min                                     | `FLUSH BINARY LOGS`, then copy every closed binlog from the oldest kept dump's position onward to `/backup/binlog/`                                                                                                                                                                             | The binlog holds every change since the dump. Copying it every 15 minutes bounds the data loss when the data directory is lost.                                                                         |
| `souqly-restore-drill.sh` | on demand                                        | restore → optional binlog replay → verify → time → drop                                                                                                                                                                                                                                         | A backup counts only once a restore has been tested. The timings give the RTO.                                                                                                                          |

**Least privilege**:

- Backups run as the MySQL user `souqly_backup`:
  - global: `RELOAD, PROCESS, REPLICATION CLIENT, BACKUP_ADMIN, SHOW_ROUTINE`;
  - on `shopdb_full`: `SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES`.
- Its password was generated on the server into `/etc/mysql/souqly-backup.cnf` (mode 0600, root). It never appeared in a chat, a script or git.
- The app user `souqly_app` now has only `SELECT, INSERT, UPDATE, DELETE` (the REVOKE of 18 Dec).

**Cost to the app**:

- `--single-transaction` takes no table locks.
- `--source-data` needs a global read lock only for the instant it reads the binlog position. That instant waits for any long statement already running, which is one more reason for the 02:30 schedule.
- The dump reads 7.6 GiB through the 4 GiB buffer pool, so performance measurements are never run while it runs.

## Measured (evidence/t07/souqly-t07-evidence-2026-12-18T00-30-08Z.txt)

| Item                        | Value                                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| First dump                  | 17 Dec 23:49 UTC, **241 s**, **1.8 GB** gzip (1,913,501,994 bytes; ≈ 4:1 on 7.6 GiB), sha256 OK, `Dump completed` |
| Binlog position in the dump | `binlog.000110:51948`                                                                                             |
| Binlog copies               | 00:00, 00:15, 00:30 UTC: `OK`, binlog.000110–000113 copied (152 KB)                                               |
| Cron                        | `/etc/cron.d/souqly-backup` (nightly 00:30, binlog `*/15`)                                                        |
| Free disk                   | 122 GB of 150 GB                                                                                                  |

At least 3 days of log lines go into the final evidence (collect again on 21 Dec or later).

## RPO and RTO

**RPO (how much data can be lost)**:

| Failure                                                      | RPO                                  | Why                                                                                                                                              |
| ------------------------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bad statement or deleted rows (human error, bug)             | **0**                                | Restore the dump and replay the binlog up to the statement before the mistake (PITR below). The binlog on the server has every committed change. |
| Data directory lost or corrupted, binlog directory intact    | **0**                                | The same replay, using the server's own binlogs.                                                                                                 |
| Data directory **and** server binlogs lost, `/backup` intact | **≤ 15 min**                         | Only binlog copies closed at most 15 minutes ago exist.                                                                                          |
| **Disk or server lost**                                      | **up to 24 h, and today everything** | `/backup` is on the **same disk** as the data (`/dev/sda1`). Without an off-site copy, a lost disk loses the backups too.                        |

The last line is the one gap. The fix is an off-site copy: after the nightly dump, `rsync` of `/backup` to another
host (a second VM or a team laptop over SSH). With that copy, the RPO for a lost disk becomes 24 h, or 15 min if the
binlog copies also go off-site every 15 minutes. **Proposed; needs a target host.**

**RTO (how long until the data is back)** = restore time + binlog replay time + verification:

- The restore time is **measured by the drill** (step 10 of the plan; table below).
- Planning estimate before the drill:
  - the dump took 241 s;
  - a single-threaded `mysql` import of 7.6 GiB with secondary indexes is usually 5–15× slower, so about 20–60 min;
  - replay of 15 minutes of binlog takes seconds today.
- If the measured restore is too slow, MySQL Shell's `util.dumpSchemas` / `util.loadDump` (parallel, chunked) is the documented alternative. The drill would measure both.

| Drill                                 | Date | Restore | Replay | Verify | Result                |
| ------------------------------------- | ---- | ------- | ------ | ------ | --------------------- |
| Full restore of the newest dump + PITR around a bad UPDATE (demo store), one run | 2026-12-19 | **1285 s** (21.4 min, 1.78 GiB dump, events_old not dumped) | **3 s** (binlog.000300 around the bad transaction) | counts OK on every table but events_old (not dumped) + CHECKSUM equal; repair 12/12 from before-images | **RTO 1288 s ≈ 21.5 min**; binlog grew 202 bytes (only the 15-min flush); replay guard 0 lines; 3 of 12 prices wrong in the copy → see *PITR finding* |

One restore served both drills (decision 19 Dec): the PITR restore is a full restore of the newest dump, timed and
verified the same way. The 21.5 min RTO is a single-threaded `mysql` import on the shared 4-vCPU server, inside the
20–60 min estimate; MySQL Shell's parallel `loadDump` stays the documented way to shorten it.

## Runbook

`/backup` is `root:root 0700`: a glob such as `/backup/dumps/*.info` must be expanded by root, not by the admin's
shell before `sudo` runs (it then matches nothing). Use `sudo sh -c 'cat "$(ls -1 /backup/dumps/*.info | sort | tail -1)"'`.

### Full restore drill (scratch schema, production untouched)

```bash
sudo /usr/local/bin/souqly-restore-drill.sh | tee /tmp/drill-$(date -u +%F).txt
```

1. Restores the newest dump into `shopdb_full_drill` with `sql_log_bin=0`, so the restore is not written to the binlog.
2. Prints the restore time.
3. Compares row counts per table with production. Production keeps growing, so it counts the rows with PK ≤ the copy's maximum PK.
4. Compares `CHECKSUM TABLE` on `tenants` and `stores`.
5. Drops the copy.

Load on the shared server: heavy disk I/O for the length of the restore. Run it at an agreed time.

### Point-in-time recovery drill (kit Part 4, demo store)

Each step that writes to production is shown and approved first.

1. **Base**: the newest nightly dump. Its `.info` gives the start position, e.g. `binlog.000110:51948`.
2. Normal activity: a few checkouts on the demo store.
3. **The mistake** (approved, demo store only): `UPDATE products SET price = 0 WHERE store_id = 201;`.
   Write down the UTC time.
4. More checkouts. These must survive the recovery.
5. `sudo /usr/local/bin/souqly-binlog-copy.sh`: closes the current binlog and copies it.
6. **Find the bad transaction** (read-only, reads the copies in `/backup/binlog`):

   ```bash
   sudo /usr/local/bin/souqly-pitr-find.sh products binlog.0001NN
   # binlog.0001NN  STOP=<start>  RESUME=<end>  2026-12-19 15:12:03 UTC  UPDATE `shopdb_full`.`products`=12
   ```

   One line per transaction that wrote `products`: STOP is the position of its first event (the GTID event before
   `BEGIN`), RESUME the `end_log_pos` of its `COMMIT` (`Xid`). Pick the `UPDATE ... =12` line at the noted time.
   `mysqlbinlog -v --base64-output=DECODE-ROWS` shows the same positions by hand.

7. **Restore and replay around it**:
   ```bash
   sudo /usr/local/bin/souqly-restore-drill.sh --target shopdb_pitr \
        --stop binlog.0001NN:<STOP> --resume binlog.0001NN:<RESUME> --keep
   ```
   - The dump is replayed up to STOP.
   - The bad transaction (STOP to RESUME) is skipped.
   - Everything after it is replayed, rewritten from `shopdb_full` to `shopdb_pitr`.
   - **Production is never written.** `--rewrite-db` only renames row events and the *default* database of a
     statement; a statement that names `shopdb_full.table` explicitly would still run against production. So
     before the restore starts, the drill decodes each replay range exactly as it will be applied (`mysqlbinlog -v`,
     same options) and refuses if the name `shopdb_full` appears anywhere in it, or if a file cannot be decoded.
   - **Nothing is written to the binlog**: every writing session runs with `sql_log_bin=0` (asserted with
     `SELECT @@session.sql_log_bin` before the restore), and the drill prints how much the binlog grew meanwhile
     (only the app's own traffic). A 12 GB restore therefore adds nothing to `/backup/binlog` or to a replica.
   - Both guarantees are tested on a throwaway MySQL 8.4 container by `ops/backup/test/rehearse-pitr.sh`
     (`evidence/t07/pitr_rehearsal_local_2026-12-19.txt`): recovery correct, production untouched, binlog +0 bytes,
     refusal on an explicitly qualified `ALTER TABLE shopdb_full.orders`, refusal on an undecodable file.
8. **Verify** in `shopdb_pitr`:
   - the demo prices are the originals;
   - the orders from step 4 are present.
9. **Repair production in one transaction, from the bad transaction's before-images** (approved; MySQL root).
   Not from `shopdb_pitr`: see *PITR finding* below. `db/t07/pitr-before-image.sh` decodes the bad transaction
   (STOP..RESUME) with `mysqlbinlog -v` and writes the repair: the old value of every changed row comes from the
   `WHERE` part (the before-image) of its row event. It refuses unless every row event is an UPDATE of
   `products` in store 201 that set price to 0, and there are exactly 12.
   ```bash
   sudo bash /tmp/pitr-before-image.sh binlog.0001NN <STOP> <RESUME> > /tmp/pitr-repair-v2.sql   # read-only
   sudo mysql --table < /tmp/pitr-repair-v2.sql    # after review: shows sku / price_now / price_before first
   ```
   The SQL is one transaction that commits only if exactly 12 rows changed (otherwise a guard statement fails,
   the client stops before `COMMIT`, and InnoDB rolls back). It is written to the binlog on purpose.
10. Drop `shopdb_pitr` without binlogging it (it was created without): `sudo mysql -e "SET SESSION sql_log_bin=0; DROP DATABASE shopdb_pitr"`.
    Record every position, time and row count in `evidence/t07/pitr_<date>.md`.

If the verification stopped half-way (e.g. the drill before 19 Dec failed on `events_old`, which the dump leaves out
on purpose), finish it on the kept copy without a new restore:
`sudo souqly-restore-drill.sh --target shopdb_pitr --verify-only --from <first table not yet checked>`.
Tables listed in the dump's `.info` as `ignored_tables` are reported as skipped, not as failures.
Counts compare the copy with the production rows whose leading primary-key column is at most the copy's maximum
(taken by a subquery, so text keys like `schema_migrations.version` need no quoting). A composite key is counted on its
leading column when that column is AUTO_INCREMENT (`events (id, occurred_at)`, 44 M rows: a primary-key range scan of
a few minutes on each side); otherwise the table is reported as skipped with the reason (`idempotency_keys
(store_id, idem_key)`: keys added after the dump sort anywhere, so the count could not match).

### PITR finding (19 Dec 2026): skipping the bad transaction is not enough

**What happened.** The drill skipped the bad transaction exactly (STOP..RESUME of `UPDATE products SET price = 0
WHERE store_id = 201`) and replayed everything after it. In `shopdb_pitr` 9 of the 12 prices came back, but
DEMO-0001..0003 were still 0.00. The 3 checkouts made after the mistake had bought exactly those products.

**Why.** The server logs rows with `binlog_format=ROW` and `binlog_row_image=FULL` (checked on the server). A
checkout's `UPDATE products SET stock_qty = stock_qty - ?` is therefore logged as the **whole row**, before and
after, and the after-image of those rows already had `price = 0` (`@7=0.00` next to the new `@8=stock_qty`). Replaying
it writes the full after-image, so the copy got price 0 back. The replay found the rows by primary key and did not
compare the other columns, so nothing failed: it was silent. A replica that skipped the same transaction would
diverge the same way.

**The general rule.** Point-in-time recovery *around* a transaction is only exact when no later transaction touched
the same rows. Any later row event on those rows carries the bad values (FULL image) or values derived from them
(here, orders 05–07 were charged 5.00 = shipping only: that is real history, a business decision, not a data repair).
So after a PITR drill, compare every row the bad transaction touched, not only "the table looks right".

**binlog_row_image=MINIMAL would have avoided it, at a price.** With MINIMAL a row event carries the primary key in
the before-image and only the changed columns in the after-image; the checkout's event is then just
`WHERE @1=60002 SET @8=99`, and the replay leaves the recovered price alone. Reproduced side by side in
`ops/backup/test/pitr-row-image.sh` (`evidence/t07/pitr_row_image_local_2026-12-19.txt`). The trade-off:

| | FULL (current) | MINIMAL |
|---|---|---|
| Replay after skipping a transaction | can re-apply bad values carried in later full rows | only changed columns: skip is enough |
| Before-images (old values) | every column, for every changed row: a repair or a "flashback" can be built from the binlog alone | primary key only: the old values are gone from the binlog |
| Binlog size and I/O | larger (whole rows, twice for an UPDATE) | smaller |
| Tables without a primary key, replicas with different column sets | safe | rows found by the PK only: needs a PK everywhere and identical schemas |

The project keeps FULL: the before-images are what made the correct repair possible, and the binlog volume is small
(the 15-minute files are mostly 202 bytes).

**The correct repair** therefore takes the old prices from the before-images of the bad transaction itself (step 9),
not from the recovered copy. The first repair script (copy prices from `shopdb_pitr` where production is 0) would have
changed only 9 rows. It was not run: checking `shopdb_pitr` first (step 8) showed the 3 wrong prices, and its guard
(exactly 12 rows, or roll back) would have refused it anyway.

### Monitoring hooks (T09)

The server side of the monitoring (`ops/monitoring/README.md`): `prometheus-node-exporter` on loopback, and backup
metrics for its textfile collector. Run once, in this order:

```bash
# from the laptop (repo root)
scp -P 443 ops/monitoring/node-exporter/souqly.conf ops/backup/souqly-backup-metrics.sh \
    ops/backup/souqly-backup.sh ops/backup/souqly-binlog-copy.sh dbadmin@<server>:/tmp/
# on the server
sudo install -D -m 644 /tmp/souqly.conf /etc/systemd/system/prometheus-node-exporter.service.d/souqly.conf
sudo systemctl daemon-reload
sudo apt-get update && sudo apt-get install -y --no-install-recommends prometheus-node-exporter
sudo install -d -m 755 /var/lib/prometheus/node-exporter
sudo install -m 755 /tmp/souqly-backup-metrics.sh /tmp/souqly-backup.sh /tmp/souqly-binlog-copy.sh /usr/local/bin/
rm -f /tmp/souqly.conf /tmp/souqly-backup-metrics.sh /tmp/souqly-backup.sh /tmp/souqly-binlog-copy.sh
sudo /usr/local/bin/souqly-backup-metrics.sh
sudo ss -ltnp | grep ':9100'                  # must show 127.0.0.1:9100 only
curl -s 127.0.0.1:9100/metrics | grep '^souqly_backup'
```

The drop-in is installed before the package, so the exporter starts on `127.0.0.1:9100` from its first second.
`--no-install-recommends` leaves out `prometheus-node-exporter-collectors` (root timers for apt/smartmon that are
not needed). The laptop reaches it with `-L 19100:127.0.0.1:9100` on the existing tunnel.

Rollback:

```bash
sudo apt-get purge -y prometheus-node-exporter
sudo rm -rf /etc/systemd/system/prometheus-node-exporter.service.d && sudo systemctl daemon-reload
sudo rm -f /usr/local/bin/souqly-backup-metrics.sh /var/lib/prometheus/node-exporter/souqly_backup.prom
# souqly-backup.sh / souqly-binlog-copy.sh skip the metrics step when the script is missing: they can stay.
sudo mysql -e "DROP USER IF EXISTS 'souqly_monitor'@'localhost'"
```

### Rollback of the backup setup

`sudo bash setup-server.sh --uninstall` removes the cron file, the scripts, the `.cnf` and the MySQL user. `/backup` stays.
