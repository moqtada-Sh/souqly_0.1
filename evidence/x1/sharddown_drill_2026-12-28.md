# X1: ShardDown drill (2026-12-28, laptop monitoring stack)

Shard 1's exporter (`mysqld-exporter-shard1`, job `mysqld-shard1`, label `shard="1"`) started for the first time today.
First it reported `mysql_up 0`. The cnf said `ssl-mode=REQUIRED`, which mysqld_exporter 0.17.2 (Go driver) does not
read, so it connected without TLS, and shard 1 requires TLS for `souqly_monitor` (Access denied without TLS; with TLS:
`souqly_monitor@localhost`, TLSv1.3, checked from the laptop). The fix was `tls=skip-verify` in the cnf; the generator
`ops/shard1/make-sql.py` now writes that. After it: `mysql_up 1`, port 3308, target up in Prometheus.

## Timeline (UTC)

| Time | What |
|---|---|
| 08:38:04 | `docker compose stop mysqld-exporter-shard1` |
| 08:38:20 | ShardDown pending (`up{job="mysqld-shard1"} == 0`) |
| 08:39:21 | ShardDown firing in Prometheus (`for: 1m`) |
| 08:39:28 | Alertmanager → alert-log: **firing** |
| 08:40:07 | `docker compose start mysqld-exporter-shard1` (stopped 2 min 3 s) |
| 08:40:29 | ShardDown inactive in Prometheus |
| 08:40:31 | Alertmanager → alert-log: **resolved** |

## The two lines of `ops/monitoring/data/alert-log/alerts.jsonl`

```json
{"received": "2026-12-28T08:39:28Z", "status": "firing", "alertname": "ShardDown", "severity": "critical", "labels": {"alertname": "ShardDown", "instance": "db102-souqly-shard1", "job": "mysqld-shard1", "project": "souqly", "severity": "critical", "shard": "1"}, "summary": "Shard 1 is unreachable (MySQL on 3308, its exporter, or the tunnel -L 13308): its stores answer 503 SHARD_UNAVAILABLE", "runbook": "docs/runbooks/shard.md", "startsAt": "2026-12-28T08:39:13.31Z", "endsAt": "0001-01-01T00:00:00Z"}
{"received": "2026-12-28T08:40:31Z", "status": "resolved", "alertname": "ShardDown", "severity": "critical", "labels": {"alertname": "ShardDown", "instance": "db102-souqly-shard1", "job": "mysqld-shard1", "project": "souqly", "severity": "critical", "shard": "1"}, "summary": "Shard 1 is unreachable (MySQL on 3308, its exporter, or the tunnel -L 13308): its stores answer 503 SHARD_UNAVAILABLE", "runbook": "docs/runbooks/shard.md", "startsAt": "2026-12-28T08:39:13.31Z", "endsAt": "2026-12-28T08:40:13.31Z"}
```
