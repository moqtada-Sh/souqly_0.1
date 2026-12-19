# SouqlyApi5xxRatioHigh

**Meaning.** More than 1 % of API requests got a 5xx answer over 5 minutes.

**Look first**
1. Dashboard → *Errors: 5xx/s by route and status*: which route, 500 or 503?
2. The API log: `level >= 50` lines for that route (each has the request id, also sent as `X-Request-Id`).
3. `db_query_timeouts_total` (*Retries and query timeouts*): 503 from `MAX_EXECUTION_TIME` means a statement ran too long.

**Usual causes.** The database or Redis unreachable (see [mysql-down.md](mysql-down.md)); statement timeouts on a
slow plan (see [api-latency.md](api-latency.md)); transactions that gave up after retries (see [deadlocks.md](deadlocks.md)).
A 402 (payment declined) or 409 (out of stock) is not a 5xx and does not count.

**Fix.** Follow the cause above. Never hide errors by raising timeouts or catching them as 200.

**Over when** the ratio is back under 1 % and the alert resolves.
