"""Build grafana/dashboards/souqly-health.json (T09), the "Souqly Health" dashboard.

The dashboard is code: edit this file and run  python ops/monitoring/grafana/build_dashboard.py
Layout, top to bottom: status tiles, then the four golden signals for the API (traffic, latency, errors) and for
the database (saturation, locks), the API's pool and transactions, the server and its backups, security, and the
alerts that are firing. One unit per panel (no second y-axis); thresholds mark the course targets.
"""
import json
from pathlib import Path

DS = {"type": "prometheus", "uid": "prometheus"}
API = 'job="souqly-api", route!~"/metrics|/health.*"'
_id = 0
panels = []
y = 0


def nid():
    global _id
    _id += 1
    return _id


def target(expr, legend="", instant=False, fmt=None):
    t = {"datasource": DS, "expr": expr, "legendFormat": legend, "refId": "A"}
    if instant:
        t["instant"] = True
        t["range"] = False
    if fmt:
        t["format"] = fmt
    return t


def targets(*ts):
    out = []
    for i, t in enumerate(ts):
        t["refId"] = chr(65 + i)
        out.append(t)
    return out


def row(title):
    global y
    panels.append({"type": "row", "title": title, "id": nid(), "collapsed": False,
                   "gridPos": {"h": 1, "w": 24, "x": 0, "y": y}, "panels": []})
    y += 1


def steps(*pairs):
    return {"mode": "absolute", "steps": [{"color": c, "value": v} for v, c in pairs]}


def stat(title, x, w, h, expr, unit, thr, desc="", mappings=None, decimals=None, novalue="no data"):
    p = {"type": "stat", "title": title, "id": nid(), "description": desc, "datasource": DS,
         "gridPos": {"h": h, "w": w, "x": x, "y": y},
         "targets": targets(target(expr, instant=True)),
         "fieldConfig": {"defaults": {"unit": unit, "thresholds": thr, "mappings": mappings or [],
                                      "color": {"mode": "thresholds"}, "noValue": novalue}, "overrides": []},
         "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                     "colorMode": "background", "graphMode": "none", "textMode": "value", "justifyMode": "center"}}
    if decimals is not None:
        p["fieldConfig"]["defaults"]["decimals"] = decimals
    panels.append(p)


def ts(title, x, w, h, tlist, unit, desc="", thr=None, stack=False, bars=False, min0=True):
    custom = {"drawStyle": "bars" if bars else "line", "lineWidth": 2, "fillOpacity": 60 if bars else 8,
              "showPoints": "never", "spanNulls": False, "axisSoftMin": 0 if min0 else None,
              "stacking": {"mode": "normal" if stack else "none", "group": "A"},
              "thresholdsStyle": {"mode": "line" if thr else "off"}}
    p = {"type": "timeseries", "title": title, "id": nid(), "description": desc, "datasource": DS,
         "gridPos": {"h": h, "w": w, "x": x, "y": y}, "targets": targets(*tlist),
         "fieldConfig": {"defaults": {"unit": unit, "custom": custom, "color": {"mode": "palette-classic"},
                                      "thresholds": thr or steps((None, "green"))}, "overrides": []},
         "options": {"legend": {"displayMode": "list", "placement": "bottom", "showLegend": True},
                     "tooltip": {"mode": "multi", "sort": "desc"}}}
    panels.append(p)


ok_map = [{"type": "value", "options": {"0": {"text": "DOWN", "color": "red", "index": 0},
                                        "1": {"text": "UP", "color": "green", "index": 1}}}]

# ---- status tiles --------------------------------------------------------------------------------------------
row("Status")
stat("API", 0, 3, 4, 'up{job="souqly-api"}', "none", steps((None, "red"), (1, "green")),
     "Prometheus can scrape the API's /metrics.", ok_map)
stat("MySQL", 3, 3, 4, 'mysql_up{job="mysqld"}', "none", steps((None, "red"), (1, "green")),
     "mysqld_exporter reaches MySQL through the SSH tunnel as souqly_monitor.", ok_map)
stat("Server (node)", 6, 3, 4, 'up{job="node"}', "none", steps((None, "red"), (1, "green")),
     "node_exporter on db102-souqly, through the tunnel (-L 19100).", ok_map)
stat("API requests/s", 9, 3, 4, f'sum(rate(http_request_duration_seconds_count{{{API}}}[5m]))', "reqps",
     steps((None, "blue")), "All API routes, 5 min rate.", decimals=2)
stat("API p95", 12, 3, 4,
     f'histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{{{API}}}[5m])))', "s",
     steps((None, "green"), (0.5, "orange"), (1, "red")), "Target: under 1 s (alert after 5 min above).",
     novalue="no traffic")
stat("API 5xx", 15, 3, 4,
     f'(sum(rate(http_request_duration_seconds_count{{{API}, status_code=~"5.."}}[5m])) or vector(0)) '
     f'/ sum(rate(http_request_duration_seconds_count{{{API}}}[5m]))', "percentunit",
     steps((None, "green"), (0.01, "red")), "Share of requests answered 5xx (alert above 1 %).", novalue="no traffic")
stat("Last backup age", 18, 3, 4, 'time() - souqly_backup_last_dump_timestamp_seconds{job="node"}', "s",
     steps((None, "green"), (26 * 3600, "red")), "Newest verified dump (alert above 26 h).")
stat("Disk free /", 21, 3, 4,
     'node_filesystem_avail_bytes{job="node", mountpoint="/", fstype!~"tmpfs|overlay"} '
     '/ node_filesystem_size_bytes{job="node", mountpoint="/", fstype!~"tmpfs|overlay"}', "percentunit",
     steps((None, "red"), (0.2, "orange"), (0.3, "green")), "Free space on the server's / (alert below 20 %).")
y += 4

# ---- API golden signals ---------------------------------------------------------------------------------------
row("API: traffic, latency, errors")
ts("Traffic: requests/s by route", 0, 8, 8,
   [target(f'sum by (route) (rate(http_request_duration_seconds_count{{{API}}}[1m]))', "{{route}}")], "reqps")
ts("Latency: p95 by route", 8, 8, 8,
   [target(f'histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{{{API}}}[5m])))',
           "{{route}}")], "s", "Red line: the 1 s target.", steps((None, "transparent"), (1, "red")))
ts("Errors: 5xx/s by route and status", 16, 8, 8,
   [target(f'sum by (route, status_code) (rate(http_request_duration_seconds_count{{{API}, status_code=~"5.."}}[1m]))',
           "{{route}} {{status_code}}")], "reqps")
y += 8

# ---- database --------------------------------------------------------------------------------------------------
row("Database (MySQL 8.4 on db102-souqly)")
ts("Saturation: threads", 0, 6, 8,
   [target('mysql_global_status_threads_running{job="mysqld"}', "running"),
    target('mysql_global_status_threads_connected{job="mysqld"}', "connected")], "short",
   "max_connections is 151; alert at 80 % connected.")
ts("Queries/s", 6, 6, 8, [target('rate(mysql_global_status_queries{job="mysqld"}[1m])', "queries")], "qps")
ts("Buffer pool hit ratio", 12, 6, 8,
   [target('1 - rate(mysql_global_status_innodb_buffer_pool_reads{job="mysqld"}[5m]) '
           '/ rate(mysql_global_status_innodb_buffer_pool_read_requests{job="mysqld"}[5m])', "hit ratio")],
   "percentunit", "Share of page reads served from the 4 GB buffer pool.", min0=False)
ts("Locks per minute", 18, 6, 8,
   [target('increase(mysql_info_schema_innodb_metrics_lock_lock_deadlocks_total{job="mysqld"}[1m])', "deadlocks"),
    target('increase(mysql_info_schema_innodb_metrics_lock_lock_timeouts_total{job="mysqld"}[1m])', "lock wait timeouts"),
    target('increase(mysql_global_status_innodb_row_lock_waits{job="mysqld"}[1m])', "row lock waits")],
   "short", "Server-wide InnoDB counters. Deadlocks fire the MySQLDeadlocks alert.", bars=True)
y += 8

# ---- API <-> DB --------------------------------------------------------------------------------------------------
row("API to database: pool, transactions, timeouts")
ts("Pool connections", 0, 8, 7, [target('db_pool_connections{job="souqly-api"}', "{{state}}")], "short")
ts("Transactions/min by outcome", 8, 8, 7,
   [target('sum by (label, outcome) (increase(db_tx_total{job="souqly-api"}[1m]))', "{{label}} {{outcome}}")],
   "short", "The API's own transactions: committed, committed_after_retry, rolled_back, retries_exhausted (alert). "
   "Scripts that run outside the API (db/t05) show only in the server-wide Locks panel.", bars=True)
ts("Retries and query timeouts per minute", 16, 8, 7,
   [target('sum by (label, errno) (increase(db_tx_retries_total{job="souqly-api"}[1m]))', "retry {{label}} {{errno}}"),
    target('sum by (route) (increase(db_query_timeouts_total{job="souqly-api"}[1m]))', "timeout {{route}}")],
   "short", "1213 deadlock, 1205 lock wait timeout; timeouts = MAX_EXECUTION_TIME (3024).", bars=True)
y += 7

# ---- server and backups -------------------------------------------------------------------------------------------
row("Server and backups")
ts("CPU busy", 0, 6, 7,
   [target('clamp_min(1 - avg(rate(node_cpu_seconds_total{job="node", mode="idle"}[2m])), 0)', "busy")], "percentunit")
ts("Memory used", 6, 6, 7,
   [target('1 - node_memory_MemAvailable_bytes{job="node"} / node_memory_MemTotal_bytes{job="node"}', "used")],
   "percentunit")
ts("Disk free on /", 12, 6, 7,
   [target('node_filesystem_avail_bytes{job="node", mountpoint="/", fstype!~"tmpfs|overlay"} '
           '/ node_filesystem_size_bytes{job="node", mountpoint="/", fstype!~"tmpfs|overlay"}', "free")],
   "percentunit", "Red line: the 20 % alert.", steps((None, "transparent"), (0.2, "red")))
stat("Last dump size", 18, 3, 7, 'souqly_backup_last_dump_bytes{job="node"}', "bytes", steps((None, "blue")),
     "From the dump's .info (events_old is not dumped).")
stat("Binlog copy age (RPO)", 21, 3, 7, 'time() - souqly_backup_last_binlog_copy_timestamp_seconds{job="node"}', "s",
     steps((None, "green"), (1800, "orange"), (3600, "red")), "The binlog is closed and copied every 15 min.")
y += 7

# ---- search (X3) ---------------------------------------------------------------------------------------------------
row("Search (X3: Elasticsearch with MySQL fallback)")
ts("Searches/s by engine", 0, 8, 7,
   [target('sum by (engine) (rate(search_requests_total{job="souqly-api"}[1m]))', "{{engine}}")], "reqps",
   "es = Elasticsearch ranked, MySQL returned the rows; mysql-fallback = the T01 LIKE statement answered (alert).")
ts("Elasticsearch latency p95 by operation", 8, 8, 7,
   [target('histogram_quantile(0.95, sum by (le, op) (rate(search_es_duration_seconds_bucket{job="souqly-api"}[5m])))', "{{op}}")],
   "s", "Red line: the 300 ms timeout after which search falls back to MySQL.", steps((None, "transparent"), (0.3, "red")))
ts("Fallbacks and write-through per minute", 16, 8, 7,
   [target('sum by (reason) (increase(search_requests_total{job="souqly-api", engine="mysql-fallback"}[1m]))', "fallback: {{reason}}"),
    target('sum by (outcome) (increase(search_es_writes_total{job="souqly-api"}[1m]))', "write-through {{outcome}}")],
   "short", "Fallback reasons: timeout, error, breaker_open.", bars=True)
y += 7

# ---- replica (X2) --------------------------------------------------------------------------------------------------
REP = 'job="mysqld-replica"'
row("Replica (X2: same host, port 3307; learning and lag measurement, not HA)")
stat("Replica IO thread", 0, 3, 7, f'mysql_slave_status_replica_io_running{{{REP}}}', "none",
     steps((None, "red"), (1, "green")), "Receives the source's binlog over SSL (souqly_repl).", ok_map)
stat("Replica SQL thread", 3, 3, 7, f'mysql_slave_status_replica_sql_running{{{REP}}}', "none",
     steps((None, "red"), (1, "green")), "Applies the received transactions (2 parallel workers).", ok_map)
ts("Replica lag (Seconds_Behind_Source)", 6, 10, 7,
   [target(f'mysql_slave_status_seconds_behind_source{{{REP}}}', "lag")], "s",
   "Orange line: the 5 s guard of the admin report's read/write split. ReplicaLagHigh fires above 30 s for 1 min.",
   steps((None, "transparent"), (5, "orange"), (30, "red")))
ts("Admin report reads by target", 16, 8, 7,
   [target('sum by (target, reason) (increase(souqly_replica_reads_total{job="souqly-api"}[5m]))', "{{target}} {{reason}}")],
   "short", "replica = served by the replica; primary = fallback (lag guard, replica error, or no replica configured).",
   bars=True)
y += 7

# ---- shards (X1) ---------------------------------------------------------------------------------------------------
SH = 'job=~"mysqld|mysqld-shard1"'
row("Shards (X1: store-level sharding, shard 0 on 3306, shard 1 on 3308)")
stat("Shard 0 MySQL", 0, 3, 7, 'mysql_up{job="mysqld"}', "none", steps((None, "red"), (1, "green")),
     "mysqld_exporter reaches shard 0 (the primary, :13306). Holds the directory (shard_map).", ok_map)
stat("Shard 1 MySQL", 3, 3, 7, 'mysql_up{job="mysqld-shard1"}', "none", steps((None, "red"), (1, "green")),
     "mysqld_exporter reaches shard 1 (:13308). ShardDown fires after 1 min down.", ok_map)
stat("Stores on shard 0", 6, 3, 7, 'sum(souqly_shard_stores{job="souqly-api", shard="0"})', "none",
     steps((None, "blue")), "From the directory (shard_map) through the API's /metrics.")
stat("Stores on shard 1", 9, 3, 7, 'sum(souqly_shard_stores{job="souqly-api", shard="1"}) or vector(0)', "none",
     steps((None, "blue")), "From the directory (shard_map) through the API's /metrics.")
ts("Connections by shard", 12, 6, 7,
   [target(f'mysql_global_status_threads_connected{{{SH}}}', "shard {{shard}}")], "short")
ts("Queries/s by shard", 18, 6, 7,
   [target(f'rate(mysql_global_status_queries{{{SH}}}[1m])', "shard {{shard}}")], "qps")
y += 7
panels.append({"type": "table", "title": "Which store is on which shard", "id": nid(), "datasource": DS,
               "description": "souqly_store_shard: value = the shard that serves the store; state from shard_map "
                              "(migrating during a move's freeze).",
               "gridPos": {"h": 8, "w": 12, "x": 0, "y": y},
               "targets": targets(target('souqly_store_shard{job="souqly-api"}', instant=True, fmt="table")),
               "transformations": [{"id": "organize", "options": {
                   "excludeByName": {"Time": True, "__name__": True, "job": True, "project": True,
                                     "instance": True, "service": True},
                   "indexByName": {"store_id": 0, "store": 1, "Value": 2, "state": 3},
                   "renameByName": {"Value": "shard"}}},
                   {"id": "sortBy", "options": {"sort": [{"field": "shard", "desc": True}]}}],
               "fieldConfig": {"defaults": {"noValue": "API not scraped"}, "overrides": []},
               "options": {"showHeader": True}})
ts("Stores by shard and state", 12, 12, 8,
   [target('sum by (shard, state) (souqly_shard_stores{job="souqly-api"})', "shard {{shard}} {{state}}")], "short",
   "A move shows as one store going migrating, then from shard 0 to shard 1.", stack=True)
y += 8

# ---- security and alerts -------------------------------------------------------------------------------------------
row("Security and alerts")
ts("Tenant violation attempts", 0, 8, 7,
   [target('sum by (route, target) (increase(souqly_tenant_violation_attempts_total{job="souqly-api"}[5m]))',
           "{{route}} {{target}}")], "short", "Cross-tenant ids that the API refused (T03).", bars=True)
ts("Login failures", 8, 6, 7,
   [target('sum by (reason) (increase(souqly_login_failures_total{job="souqly-api"}[5m]))', "{{reason}}")],
   "short", bars=True)
panels.append({"type": "table", "title": "Firing alerts", "id": nid(), "datasource": DS,
               "description": "Prometheus alert rules (ops/monitoring/prometheus/alerts.yml); runbooks in docs/runbooks/.",
               "gridPos": {"h": 7, "w": 10, "x": 14, "y": y},
               "targets": targets(target('ALERTS{alertstate="firing", alertname!="Watchdog"}', instant=True, fmt="table")),
               "transformations": [{"id": "organize", "options": {
                   "excludeByName": {"Time": True, "Value": True, "__name__": True, "alertstate": True,
                                     "job": True, "project": True},
                   "indexByName": {"alertname": 0, "severity": 1, "instance": 2}}}],
               "fieldConfig": {"defaults": {"noValue": "none firing"}, "overrides": []},
               "options": {"showHeader": True}})
y += 7

dash = {
    "uid": "souqly-health", "title": "Souqly Health", "tags": ["souqly", "t09"], "timezone": "utc",
    "schemaVersion": 41, "version": 1, "editable": False, "graphTooltip": 1, "refresh": "10s",
    "time": {"from": "now-1h", "to": "now"}, "panels": panels,
    "links": [], "annotations": {"list": []}, "templating": {"list": []},
}
out = Path(__file__).parent / "dashboards" / "souqly-health.json"
out.write_text(json.dumps(dash, indent=2) + "\n", encoding="utf-8")
print(f"wrote {out} ({len(panels)} panels)")
