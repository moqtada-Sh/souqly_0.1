# DB102 Lab Runbook — MySQL Backup Strategies on Ubuntu Server

Companion lab to Topic 6 (Recovery, Backup and Point-in-Time Restore). Every command below was run in this order on
Ubuntu 24.04.5 LTS (2 vCPU) with `mysql-server` 8.0.46-0ubuntu0.24.04.5 and `percona-xtrabackup` 8.0.35-30 from the
Ubuntu archive, on 2026-12-06. The expected output is the real output of that run (trimmed). Your timings, LSNs and
binlog file numbers can differ slightly; row counts and checksums must match exactly.

Lab database: **shopdb_backup_test** — customers 10,000 · products 2,000 · orders 100,000 · order_items 300,000 (≈ 49 MB).
It is a separate schema from the course's `shopdb`, so nothing here touches your other examples.

Kit files: `setup.sql` (creates the database and the `add_orders(n)` procedure), `mysql-backup.sh` (Step 13),
`restore-drill.sh` (Step 15), this `runbook.md`.

> `add_orders(n)` simulates customers: it inserts *n* orders in **one transaction** and touches only `orders`.
> The slides mention these purchases in passing ("Monday: 5,000 new orders arrive"); here they are explicit commands.

---

## Part 1 — Set up the lab

### Step 1 — Install MySQL Server
```bash
sudo apt update && sudo apt install -y mysql-server
sudo systemctl status mysql                 # Active: active (running)
mysql --version                             # Ver 8.0.46-0ubuntu0.24.04.5
sudo mysql -e "SELECT VERSION(), @@datadir, @@log_bin, @@binlog_format"
# 8.0.46-0ubuntu0.24.04.5 | /var/lib/mysql/ | 1 | ROW
```

### Step 2 — A backup user and a credentials file
```bash
sudo mysql -e "CREATE USER 'backup'@'localhost' IDENTIFIED BY 'Lab-Backup-2026';
  GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES, RELOAD, PROCESS,
        REPLICATION CLIENT, BACKUP_ADMIN ON *.* TO 'backup'@'localhost';"
sudo tee /root/.my.cnf <<'EOF'
[mysqldump]
user=backup
password=Lab-Backup-2026
[xtrabackup]
user=backup
password=Lab-Backup-2026
EOF
sudo chmod 600 /root/.my.cnf
```
Do not put `#` in a password inside an option file: it starts a comment.

### Step 3 — Load shopdb_backup_test and record its fingerprint
```bash
sudo mysql < setup.sql                      # about 4 s
sudo mysql -e "SELECT table_name, table_rows,
       ROUND((data_length+index_length)/1024/1024,1) AS size_mb
       FROM information_schema.tables WHERE table_schema='shopdb_backup_test'"
# customers 9595 2.0 · order_items 299117 37.6 · orders 99913 9.5 · products 2000 0.2   (table_rows is an estimate)
sudo mysql -e "CHECKSUM TABLE shopdb_backup_test.products, shopdb_backup_test.orders"
# shopdb_backup_test.products  2066009346      ← write these two numbers down
# shopdb_backup_test.orders    2444978812
sudo mysqldump shopdb_backup_test --no-data | head -3   # works without a password (reads [mysqldump])
```

### Step 4 — Check the binary log, prepare /backup
```bash
sudo mysql -e "SHOW VARIABLES WHERE Variable_name IN ('log_bin','log_bin_basename','binlog_format',
               'binlog_expire_logs_seconds','sync_binlog'); SHOW BINARY LOGS;"
# binlog_expire_logs_seconds 2592000 · binlog_format ROW · log_bin ON · sync_binlog 1
# binlog.000001 180 · binlog.000002 404 · binlog.000003 16563530   ← the load is in here
sudo mkdir -p /backup/dumps /backup/xtra /backup/binlog
```

## Part 2 — Logical backups with mysqldump

### Step 5 — Take a full dump
```bash
sudo mysqldump --single-transaction --source-data=2 --routines --events --triggers \
     shopdb_backup_test | gzip > /backup/dumps/shopdb_backup_test-$(date +%F-%H%M).sql.gz   # 0.5 s
ls -lh /backup/dumps/                       # 3.4M (20 MB of SQL)
DUMP=$(ls -t /backup/dumps/shopdb_backup_test-*.sql.gz | head -1)
zcat $DUMP | grep -m1 "CHANGE MASTER"       # -- CHANGE MASTER TO MASTER_LOG_FILE='binlog.000003', MASTER_LOG_POS=16563530;
zcat $DUMP | tail -1                        # -- Dump completed on …
zcat $DUMP | grep -c "INSERT INTO"          # 23
```

### Step 6 — Restore the dump and prove it
```bash
sudo mysql -e "DROP DATABASE shopdb_backup_test"      # the disaster
sudo mysql -e "CREATE DATABASE shopdb_backup_test"
time (zcat $DUMP | sudo mysql shopdb_backup_test)     # real 0m5.3s
sudo mysql -e "SELECT COUNT(*) AS orders FROM shopdb_backup_test.orders;
               CHECKSUM TABLE shopdb_backup_test.products"
# orders 100000 · products 2066009346  ← same as Step 3
```

## Part 3 — Physical backups with XtraBackup

### Step 7 — Install XtraBackup and take a full backup
```bash
sudo mysql shopdb_backup_test -e "CALL add_orders(5000)"   # the shop keeps selling → 105000 orders
sudo apt install -y percona-xtrabackup
xtrabackup --version                        # 8.0.35-30
sudo xtrabackup --backup --target-dir=/backup/xtra/full    # 5.0 s
# [Xtrabackup] MySQL binlog position: filename 'binlog.000004', position '157'
# [Xtrabackup] completed OK!
du -sh /backup/xtra/full                    # 151M
cat /backup/xtra/full/xtrabackup_checkpoints                # backup_type = full-backuped
```

### Step 8 — Prepare, then restore the data directory
```bash
sudo xtrabackup --prepare --target-dir=/backup/xtra/full   # 1.9 s, completed OK!  → full-prepared
# the disaster: the data directory is corrupt or the disk is gone
sudo systemctl stop mysql
sudo mv /var/lib/mysql /var/lib/mysql.broken && sudo mkdir /var/lib/mysql
sudo xtrabackup --copy-back --target-dir=/backup/xtra/full --datadir=/var/lib/mysql   # 0.4 s
sudo chown -R mysql:mysql /var/lib/mysql
sudo systemctl start mysql
sudo mysql -e "SELECT COUNT(*) AS orders FROM shopdb_backup_test.orders"   # 105000
```
Keep `/var/lib/mysql.broken` until the restore is verified.

### Step 9 — Incremental backups
```bash
sudo xtrabackup --backup --target-dir=/backup/xtra/base                    # Sunday: full, 2.8 s
sudo mysql shopdb_backup_test -e "CALL add_orders(5000)"                    # Monday: 5,000 new orders
sudo xtrabackup --backup --incremental-basedir=/backup/xtra/base \
                --target-dir=/backup/xtra/inc1                             # Monday: changes only, 2.8 s
du -sh /backup/xtra/base /backup/xtra/inc1                                 # 147M · 5.1M
sudo xtrabackup --prepare --apply-log-only --target-dir=/backup/xtra/base
sudo xtrabackup --prepare --target-dir=/backup/xtra/base --incremental-dir=/backup/xtra/inc1
grep backup_type /backup/xtra/base/xtrabackup_checkpoints                  # full-prepared
sudo systemctl stop mysql
sudo rm -rf /var/lib/mysql.broken && sudo mv /var/lib/mysql /var/lib/mysql.broken && sudo mkdir /var/lib/mysql
sudo xtrabackup --copy-back --target-dir=/backup/xtra/base --datadir=/var/lib/mysql
sudo chown -R mysql:mysql /var/lib/mysql && sudo systemctl start mysql
sudo mysql -e "SELECT COUNT(*) AS orders FROM shopdb_backup_test.orders"   # 110000
```

## Part 4 — Point-in-time recovery ("every price is 0.00")

### The story (run these to create it)
```bash
sudo mysql -e "SHOW BINARY LOGS"            # note the newest file — binlog.000008 in our run
# 02:00 nightly dump
sudo mysqldump --single-transaction --source-data=2 --routines --events --triggers \
     shopdb_backup_test | gzip > /backup/dumps/shopdb_backup_test-nightly.sql.gz
# 09:00–14:30 morning orders
sudo mysql shopdb_backup_test -e "CALL add_orders(1000)"
# 14:32 the mistake
sudo mysql shopdb_backup_test -e "UPDATE products SET price = 0.00"        # 2000 rows
# 14:33–15:00 afternoon orders
sudo mysql shopdb_backup_test -e "CALL add_orders(500)"
sudo mysql shopdb_backup_test -e "SELECT COUNT(*) FROM products WHERE price = 0;   -- 2000
                                  SELECT COUNT(*) FROM orders"                    # 111500
```

### Step 10 — Find the bad transaction in the binlog
```bash
sudo mysql -e "FLUSH BINARY LOGS"                       # closes binlog.000008
sudo cp /var/lib/mysql/binlog.000008 /backup/binlog/    # always work on a copy
sudo mysql -e "SHOW BINLOG EVENTS IN 'binlog.000008'" | grep -v -E "Write_rows|Update_rows"
# 157     Anonymous_Gtid  236     ← trx 1: morning orders
# 25553   Xid             25584
# 25584   Anonymous_Gtid  25664   ← STOP = 25584
# 25762   Table_map       25845   table_id: … (shopdb_backup_test.products)  ← the bad transaction
# 176315  Xid             176346  ← RESUME = 176346
# 176346  Anonymous_Gtid  176425  trx 3: afternoon orders
# 189172  Xid             189203
```
Use **your** binlog file number and positions in Steps 11–12.

### Step 11 — Restore, then replay up to the mistake
```bash
sudo mysql -e "DROP DATABASE shopdb_backup_test; CREATE DATABASE shopdb_backup_test"
zcat /backup/dumps/shopdb_backup_test-nightly.sql.gz | sudo mysql shopdb_backup_test      # 5.6 s → 110000 orders
zcat /backup/dumps/shopdb_backup_test-nightly.sql.gz | grep -m1 "CHANGE MASTER"           # binlog.000008, POS=157
sudo mysqlbinlog --start-position=157 --stop-position=25584 \
     /backup/binlog/binlog.000008 | sudo mysql                                          # replay 1: the morning
sudo mysql -e "SELECT COUNT(*) AS orders FROM shopdb_backup_test.orders;                -- 111000
               SELECT COUNT(*) AS zero_price FROM shopdb_backup_test.products WHERE price = 0"   # 0
```

### Step 12 — Skip the mistake and replay the rest
```bash
sudo mysqlbinlog --start-position=176346 /backup/binlog/binlog.000008 | sudo mysql      # replay 2
sudo mysql -e "SELECT COUNT(*) AS orders FROM shopdb_backup_test.orders;                -- 111500
               SELECT COUNT(*) AS zero_price FROM shopdb_backup_test.products WHERE price = 0;  -- 0
               CHECKSUM TABLE shopdb_backup_test.products"                              # 2066009346 = Step 3
```

## Part 5 — Automate and verify

### Step 13 — A daily backup script that fails loudly
```bash
sudo cp mysql-backup.sh /usr/local/bin/ && sudo chmod +x /usr/local/bin/mysql-backup.sh
```

### Step 14 — Schedule, retain, copy off-site
```bash
sudo /usr/local/bin/mysql-backup.sh         # run it once by hand first (1.1 s)
# 2026-12-06 00:24:09 OK /backup/dumps/shopdb_backup_test-2026-12-06-0024.sql.gz 3.5M
sudo tee /etc/cron.d/mysql-backup <<'EOF'
0 2 * * * root /usr/local/bin/mysql-backup.sh >> /var/log/mysql-backup.log 2>&1
30 2 * * * root rsync -az --delete /backup/ backup@10.0.0.9:/srv/mysql-backups/db1/
EOF
ls /backup/binlog/                          # binlog.000007 … binlog.000010 — PITR material
```
Replace `backup@10.0.0.9:/srv/mysql-backups/db1/` with your second machine (key-based SSH login).

### Step 15 — The restore drill
```bash
sudo cp restore-drill.sh /usr/local/bin/ && sudo chmod +x /usr/local/bin/restore-drill.sh
sudo /usr/local/bin/restore-drill.sh
# restored /backup/dumps/shopdb_backup_test-…sql.gz into shopdb_backup_test_drill in 7 s
# production 111500 · drill 111500
# shopdb_backup_test.products 2066009346 · shopdb_backup_test_drill.products 2066009346   ← identical
```

## Clean up (optional)
```bash
sudo mysql -e "DROP DATABASE shopdb_backup_test; DROP USER 'backup'@'localhost'"
sudo rm -rf /backup /var/lib/mysql.broken /etc/cron.d/mysql-backup
```

## Lab report — what to hand in
1. Step 1 version/log_bin output and your backup user's grants
2. Dump: file name, size, CHANGE MASTER line, restore time (Step 6)
3. XtraBackup: the "completed OK!" lines of backup, prepare and copy-back, and the order count after restore
4. Incremental: sizes of base and inc1, and the final backup_type line
5. PITR: your STOP and RESUME positions and the three checks after replay 2 (orders, zero prices, checksum)
6. Automation: your cron entries, one line of the backup log, the restore-drill output
7. Strategy: the RPO and RTO your plan delivers for the course project, with the numbers that prove it
