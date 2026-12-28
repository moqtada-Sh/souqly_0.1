# X2 · replica unit was not enabled at boot (found and fixed 28 Dec 2026)

**Found:** while enabling the new X1 unit `mysql-shard1` (~01:35 UTC, 28 Dec 2026), `systemctl is-enabled mysql-replica`
returned `disabled`. The replica (port 3307) was running and replicating (GTID guard and lag evidence of 19–27 Dec
are unaffected), but it would **not** have started again after a server reboot. The unit file
(`ops/replica/mysql-replica.service`) has `[Install] WantedBy=multi-user.target`; the install step started it with
`systemctl start` and never ran `systemctl enable`.

**Fixed (Moqtada, on the server, sudo):**

```
sudo systemctl enable mysql-replica
sudo systemctl enable mysql-shard1
systemctl is-enabled mysql mysql-replica mysql-shard1   # enabled · enabled · enabled
```

No restart: `enable` only creates the `multi-user.target.wants` link. Not tested by a reboot (no server reboot
before the submission, project rule).

**So it cannot go unnoticed again:**
- `ops/backup/souqly-backup-metrics.sh` (every 15 min, node_exporter textfile collector) now also writes
  `souqly_unit_enabled{unit}` and `souqly_unit_active{unit}` for `mysql`, `mysql-replica`, `mysql-shard1`.
- Alert `MySQLUnitNotEnabled` (`ops/monitoring/prometheus/alerts.yml`): `souqly_unit_enabled == 0` for 20 min,
  severity warning. promtool: 19 rules, SUCCESS.
- `ops/shard1/setup.sh check` prints `systemctl is-enabled` for the three units.

**After the fix (same session):** migrations 020/021 replicated: primary and replica both at GTID
`48b0c255-e6b7-11f1-94ec-92000a90608f:1-495`, `shards` 2, `shard_map` 201, `store_shard_state` 201 active on both.
