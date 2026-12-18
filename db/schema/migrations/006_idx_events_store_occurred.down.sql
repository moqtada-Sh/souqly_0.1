-- Undo 006: drop the T02 index (online, metadata-only for a secondary index).
ALTER TABLE events DROP INDEX idx_events_store_occurred, ALGORITHM=INPLACE, LOCK=NONE;
