-- 019 down · remove products.updated_at. INSTANT drop (MySQL >= 8.0.29): metadata only, adds one more row version.
-- The Elasticsearch incremental sync stops working after this (full reloads still work).
ALTER TABLE products
  DROP COLUMN updated_at,
  ALGORITHM = INSTANT;
