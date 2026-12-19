# SouqlyApiLatencyP95High

**Meaning.** The p95 of API request time has been above 1 s for 5 minutes (target: store pages and checkout under 1 s).

**Look first**
1. Dashboard → *Latency: p95 by route*: one route, or all of them?
2. All routes slow at once → the database or the tunnel: *Database* row (threads running, buffer pool hit ratio,
   locks) and the `Server-Timing: db;dur=…` header of a slow request.
3. One route slow → its statement. `EXPLAIN` it (never run it unbounded on `events`, `orders`, `order_items`,
   `payments`) and compare with the T02 plans in `evidence/t02/`.

**Usual causes.** A plan changed (index missing or ignored); lock waits behind a long transaction (*Locks per minute*);
the buffer pool cold after a restart; a heavy job (restore drill, dump) sharing the disk; tunnel latency (~100 ms RTT
is normal and is part of every number).

**Fix.** Long transaction → find it in `sys.innodb_lock_waits` / `information_schema.innodb_trx` and let it finish or
end it (with approval). Plan regression → the index migration from T02 (`node db/schema/migrate.js status`).
Heavy job → wait for it or move it out of busy hours.

**Over when** p95 stays under 1 s (the red line) and the alert resolves.
