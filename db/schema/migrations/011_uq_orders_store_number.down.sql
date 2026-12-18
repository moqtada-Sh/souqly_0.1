-- Undo 011: drop the unique key (online, metadata-only).
ALTER TABLE orders DROP INDEX uq_orders_store_number, ALGORITHM=INPLACE, LOCK=NONE;
