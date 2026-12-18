-- 002 · Let souqly_dba switch performance_schema consumers (T02: watch online ALTER progress).
-- Run as root on the server:  sudo mysql < 002_dba_stage_consumers.sql
--
-- db/t02/watch-alter.js turns events_stages_current/history ON for the duration of one ALTER and restores
-- their previous state afterwards (stage/innodb/alter% instruments are already enabled). Runtime only:
-- a server restart resets the consumers anyway. Narrow grant: one performance_schema table, UPDATE only.
GRANT UPDATE ON performance_schema.setup_consumers TO 'souqly_dba'@'localhost';
SHOW GRANTS FOR 'souqly_dba'@'localhost';
