# Souqly: video script (max 15 minutes)

Three speakers, about 5 minutes each. Everything shown is run live from the repository; numbers we only read come
from the evidence files named on screen. All writes go to the demo store (id 201) and are removed at the end.

| Part | Speaker | Content | Target |
|---|---|---|---|
| 1 | Batool | Site tour | 4:45 |
| 2a | Moqtada | T01/T02, T04, T05, X1 | 5:00 |
| 2b | Masa | T06, T07, T09, X2, X3/X4 | 5:00 |
| | | **Total** (15 s of margin) | **14:45** |

Never record between **00:15 and 01:00 UTC** (nightly backup; the T05 scripts refuse to start then).

---

## Part 1 · Batool · Site tour (4:45)

Browser at `http://localhost:5173`, the DB Insight HUD open in the corner.

| Time | On screen | Batool says |
|---|---|---|
| 0:00–0:30 | Home `/` | "Souqly is a marketplace where 200 independent stores sell to their own customers. Behind it is one MySQL database with about 68 million rows. Every page you see reads the real data." |
| 0:30–1:00 | HUD: point at server / db time | "This HUD shows, for every request, how long the server and the database took. It reads the Server-Timing header that the API sends. About 100 ms of each number is the SSH tunnel to the course server." |
| 1:00–1:30 | A store `/s/rodriguez-figueroa-and-sanchez-market-1`, open a product | "Each store has its own catalog. The store page and the product page stay around 200 ms." |
| 1:30–2:10 | Search `/search?q=ygoa` | "Search runs on Elasticsearch. I typed 'ygoa' with a typo and still get yoga products. The old MySQL search found nothing for typos. The rows themselves still come from MySQL, filtered by store." |
| 2:10–3:00 | Log in as the demo shopper (`/login?store=souqly-demo-store`), add two products, checkout | "I log in as a shopper of the demo store, add two products and check out. The order gets the next number of this store, with no gaps. All five tables are written in one transaction." |
| 3:00–3:40 | Log in as merchant of store 201: `/merchant` dashboard, orders, mark the new order shipped | "As the merchant I see the dashboard: sales, top products, payment mix. I can only ever see my own store. I mark the new order as shipped." |
| 3:40–4:15 | Admin `/admin`: GMV report per currency, switch ILS / EUR | "The platform admin sees daily sales for all stores of one currency. We never add different currencies together. This report reads from the replica." |
| 4:15–4:45 | Switch to Arabic (RTL), then back to English | "The whole site works in Arabic and English, right-to-left included. Now Moqtada shows what is behind it." |

---

## Part 2a · Moqtada · T01/T02, T04, T05, X1 (5:00)

Terminal in `backend/`, DBeaver with two sessions open on `db/t05/deadlock-live.sql`.

| Time | Command / screen | Moqtada says |
|---|---|---|
| 0:00–1:00 | Open `evidence/t01/app_before_2026-12-18T14-24-00/top10.md` and `evidence/t02/load_compare.md` | "T01: we ran the app's real statement mix and ranked statements by total time. The events table, 44 million rows with only a primary key, took 86 % of the time: 'recently viewed' averaged 17.6 seconds. T02: one index per migration, each measured before and after. Recently viewed went from 25 seconds to 0.7 milliseconds. Total database time in the load test went from 247 seconds to 7.7. We also show one index we removed, because it cost 600 MB and gained nothing." |
| 1:00–2:00 | `npm run demo:t04` | "T04, the checkout transaction, live. First a normal checkout: rows in five tables, stock goes down. Then a declined payment after the order was written: rollback, zero rows, stock unchanged. Then the same idempotency key again: we get the first order back, nothing is written twice. At the end the script removes its rows." |
| 2:00–2:40 | `npm run t05:race` | "T05: 50 buyers try to buy 20 units at the same moment. Exactly 20 succeed, 30 are told it is sold out, stock ends at zero, and the order numbers have no gaps. The row lock decides, not luck." |
| 2:40–3:30 | DBeaver: steps of `db/t05/deadlock-live.sql` in two sessions | "Now a deadlock by hand. Session one locks product A, session two locks product B, then each asks for the other. MySQL detects the cycle and kills one: error 1213. With our rule, always lock in ascending id order, the second session just waits, and there is no deadlock. The app also retries a deadlocked checkout automatically." (also start `npm run t05:deadlock` in the terminal: Masa uses the alert it fires in T09) |
| 3:30–5:00 | **X1: to fill after the implementation.** Planned: `move-store --store 201 --to 1` while a checkout driver runs; a checkout after the move lands on shard 1; the admin GMV report as scatter-gather over both shards | "X1, sharding: …" (text after the implementation; show the measured write-freeze time) |

---

## Part 2b · Masa · T06, T07, T09, X2, X3/X4 (5:00)

DBeaver as `souqly_dba`, Grafana `http://localhost:3000`, Kibana `http://localhost:5601`.

| Time | Command / screen | Masa says |
|---|---|---|
| 0:00–0:50 | DBeaver: `EXPLAIN SELECT event_type, COUNT(*) FROM events WHERE occurred_at >= '2026-06-01' AND occurred_at < '2026-07-01' GROUP BY event_type;` (EXPLAIN only, no execution) → `partitions` = `p2026_06` | "T06: events is partitioned by month, 33 partitions. For a one-month report MySQL reads only June's partition. Measured: 7.2 seconds before, 1.2 after. For queries an index already narrows, partitioning does not help, and we show that too." (numbers: `evidence/t06/notes.md`) |
| 0:50–1:50 | `evidence/t07/pitr_2026-12-19.md`; on the server: `sudo ls -lh /backup/dumps/ \| tail -4` and `cat` of the newest `.info` | "T07: every night at 00:30 a full dump, and every 15 minutes a copy of the binary logs. In our drill someone set every price of a store to zero by mistake. We restored and replayed everything except that one transaction in 21 minutes, with no lost orders. We also found that with FULL row images, later checkouts carry the wrong price, so we repaired from the before-images." |
| 1:50–2:50 | Grafana "Souqly Health"; Alertmanager or the alert-log showing **MySQLDeadlocks** firing from Moqtada's run | "T09: one dashboard for the API, MySQL, the server and the backups. A minute ago Moqtada's deadlock script caused real deadlocks, and here is the alert that fired for them. It resolves by itself when the deadlocks stop." |
| 2:50–4:00 | `npx tsx ../db/x2/lag.mts` (40 checkouts + bursts on store 201, restored); Grafana Replica row; the admin report's `readFrom` | "X2: a replica on the same server, kept in sync with GTIDs over TLS. We measure lag per transaction: about 4 milliseconds at the median. The admin report reads the replica, but only after the replica confirms it has every transaction the primary has; otherwise the primary answers. That way the report is never older than the primary." |
| 4:00–5:00 | Kibana dashboards; then `docker stop souqly-search-elasticsearch-1`, search `/search?q=lamp`, response header `X-Search-Engine: mysql-fallback`; `docker start souqly-search-elasticsearch-1` | "X3 and X4: Kibana shows what people search and the orders of the last 90 days. If Elasticsearch goes down, search keeps working: the API falls back to MySQL, and the header says so. In our drill, 226 searches out of 226 answered while it was down. That is Souqly. Thank you." |

---

## Checklist before recording

**Connections**
- [ ] SSH tunnel (from WSL; port 443 at the university):
  `ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100 -L 13307:127.0.0.1:3307 dbadmin@<server>`
  (after X1 also `-L 13308:127.0.0.1:3308`)
- [ ] `npm run db:ping` (from `backend/`) answers
- [ ] Replica: Yes/Yes, lag 0 (Grafana Replica row green)

**Docker**
- [ ] Redis: `docker compose up -d` in `ops/`
- [ ] Monitoring: `docker compose up -d` in `ops/monitoring` (Prometheus 9090, Alertmanager 9093, Grafana 3000, both exporters)
- [ ] Search: `docker compose up -d` in `ops/search` (Elasticsearch 9200, Kibana 5601); index count = MySQL products

**App**
- [ ] API: `npm run dev` in `backend/` (`SEARCH_ENGINE=es`, `DB_REPLICA_PORT=13307`, `SHARDING_ENABLED` as needed for X1)
- [ ] Frontend: `npm run dev` in `frontend/` → `http://localhost:5173`
- [ ] HUD visible; language switch works

**Tools**
- [ ] DBeaver: two sessions on `db/t05/deadlock-live.sql` (autocommit off), one `souqly_dba` session for EXPLAIN;
      password fields hidden
- [ ] Grafana "Souqly Health" open, time range last 15 minutes; Alertmanager tab open
- [ ] Kibana dashboards open (search analytics, orders 90 days)
- [ ] Evidence files open in tabs: T01 top10, T02 load_compare, T06 notes, T07 pitr

**Data**
- [ ] Demo store clean before: `npx tsx ../db/x2/compare-demo.mts` (from `backend/`): assertGapFree passes,
      primary = replica, `S201-00000001` present
- [ ] Same check after recording (every script restores its rows; Batool's live checkout is removed with restoreDemo)
- [ ] No `.env`, password or token on screen; terminal history cleared of secrets
- [ ] Not between 00:15 and 01:00 UTC
