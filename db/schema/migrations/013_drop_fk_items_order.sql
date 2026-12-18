-- 013 · T02: drop the now-redundant fk_items_order (order_id)
--
-- idx_items_order_product (order_id, product_id, quantity, line_total), migration 009, starts with order_id, so
-- it keeps serving the FK order_items.order_id → orders.id (the constraint stays; checked after the run).
-- Today the optimizer prefers the narrower fk_items_order and the covering index brings nothing (009: 1.0×);
-- forced, the covering lookup is 0.0023 vs 0.0047 ms per order (≈ −90 ms for store 1's top products).
-- Saves ~420 MB (order_items index_length was 837 MB for fk_items_order + fk_items_product, same key size)
-- and one index update per order_items insert/delete.
ALTER TABLE order_items DROP INDEX fk_items_order, ALGORITHM=INPLACE, LOCK=NONE;
