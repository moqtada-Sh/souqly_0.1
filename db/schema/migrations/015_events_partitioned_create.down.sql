-- Undo 015: drop the (copy) table events_p. Only valid BEFORE the swap (017); after it, undo 017 first.
DROP TABLE events_p;
