-- 017 · T06: swap the partitioned copy in (decision D4: keep events_old until after submission).
--
-- Atomic and lossless: both tables are write-locked, the rows inserted into events since the copy ended are
-- copied (catch-up by id), then both renames happen in one statement. The app waits on the lock for the few
-- seconds this takes (its event inserts are cart/checkout writes on the demo store).
-- RENAME TABLE is allowed under LOCK TABLES when every table involved is locked WRITE.
-- Before running: db/t06/copy-events.js --verify reports equal row counts per month (evidence/t06/).
-- lock_wait_timeout is 1 year on this server: a long SELECT on events would make LOCK TABLES wait, and while it
-- waits every app query on events queues behind it. 10 s caps that: on timeout nothing has changed; rerun later.
SET SESSION lock_wait_timeout = 10;
LOCK TABLES events WRITE, events_p WRITE;
SELECT COALESCE(MAX(id), 0) INTO @copied FROM events_p;
INSERT INTO events_p SELECT * FROM events WHERE id > @copied;
SELECT @copied AS copied_up_to, ROW_COUNT() AS caught_up_rows;
RENAME TABLE events TO events_old, events_p TO events;
UNLOCK TABLES;
