-- Undo 010: drop the T02 index (online, metadata-only for a secondary index).
ALTER TABLE customers DROP INDEX idx_customers_store_created, ALGORITHM=INPLACE, LOCK=NONE;
