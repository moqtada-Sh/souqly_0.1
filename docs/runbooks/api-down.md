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
