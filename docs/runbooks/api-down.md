# SouqlyApiDown

**Meaning.** Prometheus could not scrape `GET /metrics` on the API for 1 minute. Users get no answer at all.

**Look first**
1. `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4000/health` (200 = the process answers).
2. The API log (pino JSON): the last `fatal` / `error` lines, or the process exit message.
3. `GET /health/db` and `GET /health/redis`: a dependency failing at startup stops the process.

**Usual causes.** The process crashed or was stopped; a startup check failed (missing `.env` value, Redis down);
port 4000 taken by another process.

**Fix.** Start it again (`cd backend && npm run build && npm start`, or `npm run dev` while developing); if it exits at once, fix the reason in the log (never by
weakening a check). If Redis is down: `docker compose -f ops/docker-compose.yml up -d redis`.

**Over when** the alert resolves (alert-log shows `resolved`) and the Status row shows API = UP.

## When the monitoring goes down with the API

On 19 Dec 2026 Docker Desktop stopped (WSL virtual machine timeout after a disk compaction). Redis, Prometheus,
Alertmanager and Grafana all run in Docker, and the API lost Redis and exited: everything went down together, so
`SouqlyApiDown` could not fire. Nothing evaluates rules while Prometheus is down.

- **Watchdog** (`ops/monitoring/prometheus/alerts.yml`): an alert that always fires and is re-sent every 5 minutes.
  A gap in its lines in `ops/monitoring/data/alert-log/alerts.jsonl` means the monitoring itself was down for that time.
- **In production** the monitoring runs on its own host (or a managed service), never on the machine it watches, and
  the Watchdog goes to an external heartbeat service (a dead man's switch) that pages when the heartbeats stop. A
  Grafana alert does not help here: Grafana runs in the same Docker as Prometheus.
