# Souqly — Multi-tenant eCommerce Marketplace

DB102 Advanced Database Systems · Fall 2026 · Group 01
Team: Moqtada Shehadeh (lead), Batool AbuYaman, Masa AbuLawi

A multi-vendor marketplace on the course's multi-tenant MySQL database `shopdb_full`
(71.9M rows imported, exact counts: 180 tenants, 200 stores, 1.5M customers, 60K products, 6.0M orders, 14.4M order items, 6.0M payments, 44M events).

**Report:** `docs/report/DB102-Final-01-Souqly.pdf` · appendix `docs/report/DB102-Final-01-Souqly-Appendix.pdf` ·
every number → evidence → command: `docs/evidence-index.md` · video script: `docs/report/video-script.pdf`.

## Layout
| Folder | What is in it |
|---|---|
| `backend/` | Node.js + Express API (raw SQL, tenant middleware, checkout transaction, shard routing) |
| `frontend/` | React + TypeScript storefront, merchant dashboard, admin area |
| `db/schema/` | final schema (`souqly_final_schema.sql`), migrations |
| `db/t01/` … `db/t07/`, `db/x1/` … `db/x3/` | scripts that prove each course objective (run live in the video) |
| `evidence/` | outputs of those scripts: rankings, plans, before/after numbers |
| `ops/` | Redis (`docker-compose.yml`), backup, monitoring, replica, shard 1, search |
| `docs/` | report, ERD, design notes per topic, runbooks |

## Docs map
| File | What it explains |
|---|---|
| `docs/report/` | final report (PDF + markdown source), appendix, video script |
| `docs/evidence-index.md` | every number in the report → evidence file → command to re-run it |
| `docs/defense-guide.md` / `.pdf` | per topic: problem, choice, numbers, limits, hard questions (Arabic) |
| `docs/erd.md`, `docs/erd/` | full ERD (server export) and the core ERD used in the report |
| `docs/api.md` | API contract for the frontend |
| `docs/tenant-isolation.md` | the three isolation layers and the proof (T03) |
| `docs/transactions.md` | checkout transaction rules (T04) |
| `docs/backup-recovery.md` | backup, PITR, RPO/RTO (T07) |
| `docs/release.md`, `docs/runbooks/` | release/rollback and one runbook per alert (T09) |
| `docs/replication.md` | replica, GTID guard, lag (X2) |
| `docs/sharding.md` | shard directory, fence, store moves (X1) |
| `docs/search.md` | Elasticsearch and Kibana (X3, X4) |
| `docs/server-access.md` | SSH tunnel and ports |

## Database access
The server is reached through an SSH tunnel:
`ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 13307:127.0.0.1:3307 -L 13308:127.0.0.1:3308 dbadmin@<server>`
→ primary `127.0.0.1:13306`, replica `13307`, shard 1 `13308`.
SSH listens on 22 and 443 (443 for networks that block 22): `docs/server-access.md`.
- `souqly_app`: the web app's user, `shopdb_full` only (least privilege).
- `souqly_dba`: measurement and operations (performance_schema, SET GLOBAL, backups).

## Run it
Passwords go in git-ignored `.env` files: copy each `.env.example` (`backend/`, `db/`, `frontend/`) to `.env`.

```bash
docker compose -f ops/docker-compose.yml up -d      # Redis (carts, sessions)
cd backend && npm install && npm run db:ping        # the tunnel and the app user work
npm run dev                                         # API (backend/)
npm test && npm run typecheck && npm run lint       # checks (backend/)
cd ../frontend && npm install && npm run dev        # http://localhost:5173
```
Monitoring: `docker compose -f ops/monitoring/docker-compose.yml up -d` (`ops/monitoring/README.md`).
Search: `docs/search.md`.

## Course objectives
| Objective | Where | Run (from `backend/` unless noted) |
|---|---|---|
| T01 Query processing | `db/t01/`, `evidence/t01/` | `db/`: `npm run t01:workload`, `npm run t01:collect` (`db/t01/README.md`) |
| T02 Indexing | `db/t02/`, `evidence/t02/` | `db/`: `node t02/bench.js list` |
| T03 Tenant isolation | `docs/tenant-isolation.md`, `evidence/tenant-isolation/` | `npm run proof:isolation` |
| T04 Transactions | `db/t04/`, `docs/transactions.md` | `npm run demo:t04` |
| T05 Concurrency | `db/t05/`, `evidence/t05/` | `npm run t05:race`, `npm run t05:deadlock`, `npm run t05:isolation` |
| T06 Partitioning | `db/t06/`, `evidence/t06/` | `db/`: `node t06/measure-month.js` |
| T07 Backup and PITR | `ops/backup/`, `db/t07/`, `docs/backup-recovery.md` | on the server: `ops/backup/README.md` |
| T09 Monitoring | `ops/monitoring/`, `docs/runbooks/`, `evidence/t09/` | see Monitoring above |
| X1 Sharding | `db/x1/`, `ops/shard1/`, `docs/sharding.md` | `npx tsx ../db/x1/move-store.mts --store 201 --to 1 --dry-run` |
| X2 Replica | `db/x2/`, `ops/replica/`, `docs/replication.md` | `npx tsx ../db/x2/lag.mts` |
| X3 / X4 Search, Kibana | `db/x3/`, `ops/search/`, `docs/search.md` | `npx tsx ../db/x3/compare.mts` |

Writes from these scripts go only to demo store 201 and are restored afterwards.
