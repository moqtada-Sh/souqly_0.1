-- Undo 008: drop the T02 index (online, metadata-only for a secondary index).
ALTER TABLE orders DROP INDEX idx_orders_created, ALGORITHM=INPLACE, LOCK=NONE;
