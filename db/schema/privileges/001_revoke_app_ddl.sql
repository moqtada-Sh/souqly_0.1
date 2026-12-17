-- Least privilege for the web app (docs/tenant-isolation.md, "Recommendation").
-- souqly_app needs only SELECT, INSERT, UPDATE, DELETE on shopdb_full; schema changes run as souqly_dba
-- (db/schema/migrate.js). Removing DDL means a SQL injection or a leaked app password cannot drop,
-- alter or index tables, or plant a trigger.
--
-- Who runs it: MySQL root on the server (souqly_dba has no GRANT OPTION, so it cannot revoke):
--   sudo mysql < 001_revoke_app_ddl.sql
-- Impact: no table locks, instant. Database-level privilege changes apply to new connections / next USE,
-- so restart the backend afterwards. Rollback: 001_revoke_app_ddl.rollback.sql.

REVOKE CREATE, DROP, REFERENCES, INDEX, ALTER, CREATE VIEW, SHOW VIEW, TRIGGER
  ON shopdb_full.* FROM 'souqly_app'@'localhost';

SHOW GRANTS FOR 'souqly_app'@'localhost';
