-- 018 · T06 partition maintenance: add next month's partition by splitting pmax (the routine monthly job).
--
-- REORGANIZE PARTITION rewrites only the partitions it names. pmax is empty (no event is dated after
-- 2027-03), so this moves 0 rows and takes well under a second; the other 32 partitions are not touched.
-- Run it before the first event of April 2027 exists; if pmax already holds rows, they are moved into the
-- right partition (that is the reason for pmax: no insert ever fails for lack of a partition).
-- The EXPLAIN before/after (evidence/t06/) shows a query on April 2027 reading p2027_04 instead of pmax.
ALTER TABLE events REORGANIZE PARTITION pmax INTO (
  PARTITION p2027_04 VALUES LESS THAN ('2027-05-01'),
  PARTITION pmax VALUES LESS THAN (MAXVALUE)
);
