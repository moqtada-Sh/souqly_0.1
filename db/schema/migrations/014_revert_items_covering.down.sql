-- Undo 014: back to the state after 013 (covering index only).
ALTER TABLE order_items ADD INDEX idx_items_order_product (order_id, product_id, quantity, line_total), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE order_items DROP INDEX fk_items_order, ALGORITHM=INPLACE, LOCK=NONE;
