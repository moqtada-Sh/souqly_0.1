# Runbook: ShardDown (X1)

Shard 1 is a second mysqld on the same host (port 3308, `mysql-shard1.service`, datadir `/var/lib/mysql-shard1`).
Only the stores the directory (`shard_map` on shard 0) places on shard 1 depend on it. While it is down those
stores answer `503 SHARD_UNAVAILABLE` with `Retry-After: 5`; every store on shard 0 keeps working, and the admin GMV
report answers 503 rather than a partial total (docs/sharding.md).

**Alert**
- *ShardDown*: for 1 minute, the shard 1 exporter is down, cannot reach MySQL on 3308, or the API cannot reach
  shard 1. Causes: the service is stopped, the tunnel lacks `-L 13308:127.0.0.1:3308`, or the exporter container is
  stopped (then only the monitoring is blind).

**Look first**
```bash
# laptop
docker compose -f ops/monitoring/docker-compose.yml ps mysqld-exporter-shard1
curl -s 127.0.0.1:9106/metrics | grep '^mysql_up'
# server
systemctl status mysql-shard1 --no-pager | sed -n '1,5p'
sudo mysql -S /run/mysqld-shard1/mysqld.sock -e "SELECT state, COUNT(*) FROM shopdb_full.store_shard_state GROUP BY state"
sudo tail -20 /var/log/mysql/shard1-error.log
```

**Fix**
- Exporter stopped: `docker compose -f ops/monitoring/docker-compose.yml up -d mysqld-exporter-shard1`.
- Tunnel: reopen it with `-L 13308:127.0.0.1:3308`.
- Service: `sudo systemctl start mysql-shard1` and read the error log first. Never start a move while it is down;
  a move that was frozen stays frozen until `--rollback` (docs/sharding.md §4).

**Resolved when** `mysql_up{job="mysqld-shard1"}` is 1 and the admin Shards page shows shard 1 reachable.
