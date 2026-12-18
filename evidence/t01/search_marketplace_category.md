# search_marketplace + category: re-measured (2026-12-18)

Change: `category` added to the SELECT list of the marketplace search (the result cards draw the product art from it).
Same predicate, same ORDER BY, same LIMIT: the plan is the same scan of `products`, one more column per row read.

Server time (performance_schema), 5 interleaved runs per word after one warm-up, medians; souqly_dba, through the tunnel (not in these numbers).

| word | old ms | new ms | rows examined | rows sent |
|---|---|---|---|---|
| lamp | 49.05 | 52.85 | 60037 | 24 |
| honey | 47.11 | 50.85 | 60037 | 24 |
| watch | 45.09 | 47.94 | 60037 | 24 |
| case | 49.05 | 50.98 | 60037 | 24 |
| oak | 47.37 | 46.89 | 60037 | 24 |
| linen | 51.83 | 35.39 | 60037 | 24 |
| shoes | 50.88 | 52.73 | 60037 | 24 |
| mask | 49.19 | 52.14 | 60037 | 24 |
| **median** | **49.05** | **50.91** | | |

Plans (EXPLAIN, word "lamp"):

```
old: type=ALL key=null rows=59879 Extra=Using where; Using filesort
new: type=ALL key=null rows=59879 Extra=Using where; Using filesort
```

## product_view INSERT: partition pruning (EXPLAIN only, nothing written)

```sql
INSERT INTO events (tenant_id, store_id, customer_id, session_id, event_type, product_id, device, country_code, properties, occurred_at) VALUES (?, ?, ?, ?, 'product_view', ?, ?, ?, NULL, UTC_TIMESTAMP(3))
```

UTC now: 2026-12-18 20:49:33.584 · EXPLAIN: select_type=INSERT table=events partitions=p2026_12

Newest partitions: pmax < MAXVALUE · p2027_04 < '2027-05-01' · p2027_03 < '2027-04-01'
