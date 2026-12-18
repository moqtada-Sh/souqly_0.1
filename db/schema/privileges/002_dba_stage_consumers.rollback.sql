-- Undo 002 (run as root):  sudo mysql < 002_dba_stage_consumers.rollback.sql
REVOKE UPDATE ON performance_schema.setup_consumers FROM 'souqly_dba'@'localhost';
SHOW GRANTS FOR 'souqly_dba'@'localhost';
