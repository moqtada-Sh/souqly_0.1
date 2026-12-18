-- Undo 017: put the unpartitioned table back. Rows inserted into the partitioned events after the swap are
-- copied back first (same lock + catch-up pattern), so nothing is lost.
-- lock_wait_timeout is 1 year on this server: a long SELECT on events would make LOCK TABLES wait, and while it
-- waits every app query on events queues behind it. 10 s caps that: on timeout nothing has changed; rerun later.
SET SESSION lock_wait_timeout = 10;
LOCK TABLES events WRITE, events_old WRITE;
SELECT COALESCE(MAX(id), 0) INTO @kept FROM events_old;
INSERT INTO events_old SELECT * FROM events WHERE id > @kept;
RENAME TABLE events TO events_p, events_old TO events;
UNLOCK TABLES;
