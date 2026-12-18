// Shopper analytics written by the app (append-only, single-row inserts on the partitioned events table).
// tenant_id, store_id and customer_id come from the token, never from the request body.

/** product_view: one row when a signed-in shopper opens a product page (client sends it once per product per
 *  session). occurred_at = now, so the row lands in the current month's partition (EXPLAIN in evidence/t06). */
export const INSERT_PRODUCT_VIEW = `INSERT INTO events (tenant_id, store_id, customer_id, session_id, event_type, product_id, device, country_code, properties, occurred_at) VALUES (?, ?, ?, ?, 'product_view', ?, ?, ?, NULL, UTC_TIMESTAMP(3))`;
