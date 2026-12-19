# Runbooks (T09)

One page per alert in `ops/monitoring/prometheus/alerts.yml`. Each page: what the alert means, what to look at first,
the usual causes, the fix, and how to see that it is over. Dashboard: Grafana → **Souqly Health**
(`http://127.0.0.1:3000/d/souqly-health`). Alert history: `ops/monitoring/data/alert-log/alerts.jsonl`.

| Alert | Severity | Runbook |
|---|---|---|
| SouqlyApiDown | critical | [api-down.md](api-down.md) |
| SouqlyApiLatencyP95High | warning | [api-latency.md](api-latency.md) |
| SouqlyApi5xxRatioHigh | critical | [api-5xx.md](api-5xx.md) |
| SouqlyTxRetriesExhausted, MySQLDeadlocks | warning | [deadlocks.md](deadlocks.md) |
| SouqlyTenantViolationAttempt | warning | [tenant-violation.md](tenant-violation.md) |
| MySQLDown, MySQLExporterDown, MySQLConnectionsHigh | critical / warning | [mysql-down.md](mysql-down.md) |
| ServerDiskFreeLow, BackupTooOld, BackupMetricsMissing, NodeExporterDown | critical / warning | [disk-and-backup.md](disk-and-backup.md) |

Rules that hold during every incident: the app uses only `souqly_app`; schema changes and bulk writes are shown and
approved before they run; nothing heavy on the database between 00:15 and 01:00 UTC (the nightly dump).
