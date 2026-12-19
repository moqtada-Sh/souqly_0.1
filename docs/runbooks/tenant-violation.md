# SouqlyTenantViolationAttempt

**Meaning.** The API refused a request that named an id belonging to another store (T03). Nothing leaked (the
request was refused), but someone tried.

**Look first**
1. The API log line with `event: "tenant_violation_attempt"` (warn): `userId`, `tokenStoreId` (from the JWT), `route`,
   `targetType`, `targetId`, `targetStoreId`, and the request id.
2. Dashboard → *Tenant violation attempts* by route and target.

**Usual causes.** A frontend bug that keeps an id from another store (after switching stores); a user probing ids;
the T03 isolation tests in `backend/tests` (`npm test`), which trigger it on purpose.

**Fix.** Frontend bug → fix the stale id. Probing from one account → lock the account and keep the log lines.
Never "fix" it by removing the `store_id = ?` predicate or the check.

**Over when** no new attempts for 5 minutes (the alert resolves by itself).
