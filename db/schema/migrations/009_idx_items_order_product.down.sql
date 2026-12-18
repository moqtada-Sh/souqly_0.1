-- Undo 009: drop the T02 index (online, metadata-only for a secondary index).
ALTER TABLE order_items DROP INDEX idx_items_order_product, ALGORITHM=INPLACE, LOCK=NONE;
