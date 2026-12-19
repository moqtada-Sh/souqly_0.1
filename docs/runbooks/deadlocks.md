# MySQLDeadlocks / SouqlyTxRetriesExhausted

**Meaning.**
- *MySQLDeadlocks*: InnoDB detected at least one deadlock in the last minute (server-wide counter
  `information_schema.innodb_metrics.lock_deadlocks`, any client).
- *SouqlyTxRetriesExhausted*: `withTransaction` retried a deadlock (1213) or lock wait timeout (1205) 4 times and
  then gave up; the caller got an error.

A single deadlock that was retried is expected under load and harmless (T05: the checkout locks rows in one fixed
order, so it does not deadlock with itself). Repeated deadlocks, or any exhausted retry, need a look.

**Look first**
1. `SHOW ENGINE INNODB STATUS\G` as `souqly_dba`, section *LATEST DETECTED DEADLOCK*: the two statements and the
   locks they held and waited for.
2. Dashboard → *Transactions/min by outcome* and *Retries*: which `label` (checkout, fulfil, …) and which errno.

**Usual causes.** Two code paths that lock the same rows in opposite orders (reproduced on purpose by
`npm run t05:deadlock`, see `docs/transactions.md` §6); a long transaction holding locks; a manual session left open
in DBeaver.

**Fix.** Make both paths lock in the same order (primary key ascending, as `LOCK_PRODUCTS` does); keep
transactions short; close idle sessions. Do not disable `innodb_deadlock_detect`.

**Over when** the counter stops growing and the alert resolves (`MySQLDeadlocks` resolves one minute after the last one).
