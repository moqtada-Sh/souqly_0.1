# T02 — decisions and candidates not built

- **products FULLTEXT (title): postponed to X3 (D3, decided 18 Dec).**
  - Marketplace search is 40 ms server time (T01-final rank 9). It already meets the < 2 s target.
  - A FULLTEXT index needs the statement rewritten to `MATCH … AGAINST`. That changes the meaning: whole words instead of substrings,
    a minimum token size, and stopwords.
  - The bonus path X3 (Elasticsearch) addresses relevance properly. If X3 is not reached, FULLTEXT is the fallback.
- **UNIQUE orders (store_id, order_number): duplicate check done 18 Dec.**
  - 0 duplicated pairs; every order number matches `S<3-digit store>-<8-digit seq>` with the right store.
  - The check was a full scan with GROUP BY: 31.1 s.
  - Integrity key (T03 rule 2: candidate key per tenant). Proposed as migration 011.
- **session_events:** no endpoint (no tenant predicate in the T01 text); not indexed.
