-- Undo 003 after the T02 index builds (run as root):  sudo mysql < 003_dba_file_for_ddl_tmpdir.rollback.sql
REVOKE FILE ON *.* FROM 'souqly_dba'@'localhost';
SHOW GRANTS FOR 'souqly_dba'@'localhost';
