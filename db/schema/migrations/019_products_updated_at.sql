-- 019 · X3 (Elasticsearch sync): products.updated_at, the change marker for the incremental sync.
--
-- ALGORITHM=INSTANT: a metadata-only change, no table copy, no row rewrite, a brief metadata lock only. If MySQL
-- cannot do it instantly it REFUSES with an error (it never falls back to INPLACE/COPY when ALGORITHM is named);
-- then nothing changed and we decide again. Rehearsed on MySQL 8.4 with this exact table definition (19 Dec 2026).
-- products has 0 row versions today (information_schema.innodb_tables.total_row_versions); this makes it 1 (max 64).
--
-- Behaviour (all in UTC: the server is SYSTEM = UTC and the app's sessions SET time_zone = '+00:00'):
--   * rows that exist now read the time of this ALTER (the first full load of the index comes after it);
--   * any UPDATE that changes a value sets updated_at, so EVERY checkout (stock_qty - n) bumps it, as do merchant
--     edits and writes from outside the app (e.g. the 19 Dec PITR repair run as root); an UPDATE that changes
--     nothing leaves it alone;
--   * the app's INSERT names its columns and leaves updated_at out, so a new product gets the insert time.
-- No index: the incremental sync scans 60K rows (WHERE updated_at > ?) once a minute, a few ms on the server.
-- Statement texts in db/t01/queries.js and backend/src/sql are unchanged (they name their columns; parity test
-- compares texts), so the T01/T02 measurements and the parity test are not affected.
ALTER TABLE products
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ALGORITHM = INSTANT;
