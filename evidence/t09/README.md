# T09 evidence: monitoring and alerts (19 Dec 2026)

Stack: `ops/monitoring/` (Prometheus, Alertmanager, Grafana, mysqld_exporter on the laptop; node_exporter on the
server, loopback only, through the SSH tunnel). Setup and server-side record: `server_setup_2026-12-19.md`.
Every number about the database comes through the SSH tunnel (~100 ms RTT); it does not change what the alerts detect.

## Alerts that really fired and resolved (alert-log webhook, `alerts_2026-12-19.jsonl`)

| received (UTC) | status | alert | severity | summary |
|---|---|---|---|---|
| 13:56:28 | firing | MySQLExporterDown | warning | mysqld_exporter is not running (monitoring blind spot, not a database outage) |
| 13:57:08 | firing | NodeExporterDown | warning | node_exporter on db102-souqly is unreachable (service stopped or tunnel without -L 19100) |
| 14:22:36 | resolved | NodeExporterDown | warning | node_exporter on db102-souqly is unreachable (service stopped or tunnel without -L 19100) |
| 14:26:29 | resolved | MySQLExporterDown | warning | mysqld_exporter is not running (monitoring blind spot, not a database outage) |
| 15:42:23 | firing | MySQLDeadlocks | warning | 6.067 InnoDB deadlock(s) in the last minute |
| 15:44:11 | resolved | MySQLDeadlocks | warning | 8.516 InnoDB deadlock(s) in the last minute |
| 15:52:23 | firing | MySQLDown | critical | MySQL on db102-souqly is unreachable (server or SSH tunnel down) |
| 15:53:22 | firing | NodeExporterDown | warning | node_exporter on db102-souqly is unreachable (service stopped or tunnel without -L 19100) |
| 15:59:17 | resolved | MySQLDown | critical | MySQL on db102-souqly is unreachable (server or SSH tunnel down) |
| 15:59:17 | resolved | NodeExporterDown | warning | node_exporter on db102-souqly is unreachable (service stopped or tunnel without -L 19100) |

| Scenario | How it was caused | Fired | Resolved |
|---|---|---|---|
| Exporters not yet installed | stack started before `souqly_monitor` / node_exporter existed | 13:56 / 13:57 | 14:26 / 14:22 (after the server setup) |
| Real InnoDB deadlocks | `npm run t05:deadlock` (10 deadlocks on demo store 201, store restored) | 15:42:23 | 15:44:11 |
| Database unreachable | SSH tunnel closed 15:50:53 UTC; Prometheus saw `mysql_up 0` 15:51:00 → 15:58:15 and `up{job="node"} 0` 15:51:15 → 15:58:15 | MySQLDown 15:52:23, NodeExporterDown 15:53:22 (after their `for` of 1 and 2 min) | both 15:59:17 |

MySQLDeadlocks shows the value "6.067": `increase()` over 1 minute extrapolates from the scraped samples; the run
had 10 deadlocks. The rule only asks for "more than 0".

Not caused on purpose (their thresholds cannot be reached safely on the shared server): SouqlyApiLatencyP95High,
SouqlyApi5xxRatioHigh, SouqlyTxRetriesExhausted, SouqlyTenantViolationAttempt, MySQLConnectionsHigh,
ServerDiskFreeLow, BackupTooOld, BackupMetricsMissing. Their expressions evaluate on live data (disk free 62 %,
backup age 15 h, see the dashboard) and pass `promtool check rules`.

## Dashboard "Souqly Health"

- `dashboard_2026-12-19.png`: first data from all four sources (API, mysqld, node, backup metrics), 14:27 UTC.
- `dashboard_after_pitr_2026-12-19.png`: 2 h, with the PITR restore (14:35–14:57: CPU ~40 %, disk free 66 % → 54 %
  → 62 % after the DROP, buffer pool hit ratio dip) and the deadlock spike (15:42).
- `dashboard_final_2026-12-19.png`: 3 h, also the tunnel outage (gap 15:51–15:58).

The "Transactions/min" panel is the API's own transactions; the T05 scripts run in their own process, so their
deadlocks appear in the server-wide Locks panel (InnoDB `lock_deadlocks`), which is what the alert uses.

## An outage the monitoring could not see (16:14 UTC) and the fix

- ~16:14 UTC the laptop's Docker Desktop stopped (WSL `HCS_E_CONNECTION_TIMEOUT` after a disk compaction). Redis,
  Prometheus, Alertmanager and Grafana went down together; the API process lost Redis and exited (code 4).
  **SouqlyApiDown did not fire**, because the Prometheus that evaluates it was down too. Nothing in the alert log
  between 15:59 and 16:36.
- After a reboot (Docker back ~16:35) Prometheus came up before the API was restarted, and the pipeline caught that:
  SouqlyApiDown firing 16:36:51 → resolved 16:39:50; MySQLDown / NodeExporterDown resolved 16:38:55 / 16:38:41
  (tunnel and API were started again).
- Fix: a **Watchdog** alert (always firing, re-sent every 5 min, first heartbeat 16:41:02Z): a gap in its lines
  means the monitoring was down. In production the monitoring belongs on a separate host and the Watchdog goes to an
  external dead man's switch (docs/runbooks/api-down.md).
- The 40 requests `GET /api/stores/201/products?limit=12` → 404 in the API log at 14:27 UTC were the traffic loop
  used to fill the first dashboard screenshot (wrong path: the route takes the store slug, not its id). It ended then.
