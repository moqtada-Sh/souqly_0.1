-- Restores the privileges removed by 001_revoke_app_ddl.sql (only if something legitimately needs them).
GRANT CREATE, DROP, REFERENCES, INDEX, ALTER, CREATE VIEW, SHOW VIEW, TRIGGER
  ON shopdb_full.* TO 'souqly_app'@'localhost';

SHOW GRANTS FOR 'souqly_app'@'localhost';
