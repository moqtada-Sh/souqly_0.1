#!/bin/bash
# /usr/local/bin/mysql-backup.sh — daily dump of shopdb_backup_test + copy of the binary logs, 7-day retention
set -euo pipefail
DB=shopdb_backup_test; DUMPS=/backup/dumps; BINLOGS=/backup/binlog; KEEP_DAYS=7
FILE="$DUMPS/$DB-$(date +%F-%H%M).sql.gz"
# 1. consistent dump, binlog position in the header
mysqldump --single-transaction --source-data=2 --routines --events --triggers "$DB" | gzip > "$FILE"
# 2. the file must end with "Dump completed", otherwise it was cut short
zcat "$FILE" | tail -1 | grep -q "Dump completed" || { echo "BAD DUMP $FILE"; exit 1; }
# 3. close the current binlog and copy the finished ones next to the dumps
mysql -e "FLUSH BINARY LOGS"
rsync -a --exclude binlog.index /var/lib/mysql/binlog.0* "$BINLOGS/"
# 4. keep only the last KEEP_DAYS days of dumps
find "$DUMPS" -name "$DB-*.sql.gz" -mtime +$KEEP_DAYS -delete
echo "$(date '+%F %T') OK $FILE $(du -h "$FILE" | cut -f1)"
