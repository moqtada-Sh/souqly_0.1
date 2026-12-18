-- 003 · Temporary: FILE for souqly_dba, so a migration can SET SESSION innodb_tmpdir (T02 index builds).
-- Run as root on the server:  sudo mysql < 003_dba_file_for_ddl_tmpdir.sql
--
-- Why: /tmp is a 3.8 GB tmpfs; the events index builds need ~2–3 GB of sort files each. MySQL requires FILE
-- to set innodb_tmpdir, even for one session. FILE also allows LOAD DATA INFILE / SELECT … INTO OUTFILE,
-- but @@secure_file_priv limits both to /var/lib/mysql-files, so the reach is that one directory.
-- Revoke when the T02 builds are done (003_*.rollback.sql); the plan tracks it.
GRANT FILE ON *.* TO 'souqly_dba'@'localhost';
SHOW GRANTS FOR 'souqly_dba'@'localhost';
