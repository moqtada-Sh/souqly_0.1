#!/bin/bash
# /usr/local/bin/restore-drill.sh: newest dump → scratch schema → compare
set -euo pipefail; DB=shopdb_backup_test; DRILL=${DB}_drill; START=$(date +%s)
LATEST=$(ls -t /backup/dumps/$DB-*.sql.gz | head -1)
mysql -e "DROP DATABASE IF EXISTS $DRILL; CREATE DATABASE $DRILL"
zcat "$LATEST" | mysql "$DRILL"
echo "restored $LATEST into $DRILL in $(( $(date +%s) - START )) s"
mysql -e "SELECT 'production' AS copy_, COUNT(*) AS orders FROM $DB.orders
          UNION ALL SELECT 'drill', COUNT(*) FROM $DRILL.orders;
          CHECKSUM TABLE $DB.products, $DRILL.products"
mysql -e "DROP DATABASE $DRILL"
