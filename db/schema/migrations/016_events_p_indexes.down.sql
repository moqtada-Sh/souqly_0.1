-- Undo 016 (before the swap): drop the two indexes of events_p.
ALTER TABLE events_p DROP INDEX idx_events_store_customer, DROP INDEX idx_events_store_occurred, ALGORITHM=INPLACE, LOCK=NONE;
