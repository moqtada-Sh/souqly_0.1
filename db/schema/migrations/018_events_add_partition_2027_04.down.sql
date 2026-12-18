-- Undo 018: merge p2027_04 back into pmax (rows of April 2027, if any, move into pmax).
ALTER TABLE events REORGANIZE PARTITION p2027_04, pmax INTO (
  PARTITION pmax VALUES LESS THAN (MAXVALUE)
);
