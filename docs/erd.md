# Souqly ERD

Generated 2026-12-28 10:33:31 UTC by `db/s/export-schema.mts` from information_schema (tables, columns, primary keys,
foreign keys) of `shopdb_full`; `events_old` left out. Rendered: `docs/erd/erd.svg`, `docs/erd/erd.png`.

- Solid line: a FOREIGN KEY constraint (`||` required, `|o` the column may be NULL).
- Dashed line: the column names another table's id, but the database does not enforce it (no FK).

```mermaid
erDiagram
  tenants {
    int id PK
    varchar name
    enum plan
    char country_code
    datetime created_at
  }
  stores {
    int id PK
    int tenant_id FK
    varchar name
    varchar slug
    char currency
    datetime created_at
  }
  customers {
    bigint id PK
    int tenant_id
    int store_id FK
    varchar email
    varchar first_name
    varchar last_name
    varchar phone
    varchar city
    char country_code
    datetime created_at
  }
  events {
    bigint id PK
    int tenant_id
    int store_id
    bigint customer_id
    char session_id
    enum event_type
    bigint product_id
    bigint order_id
    enum device
    char country_code
    json properties
    datetime occurred_at PK
  }
  orders {
    bigint id PK
    int tenant_id
    int store_id FK
    bigint customer_id FK
    varchar order_number
    enum status
    enum channel
    char currency
    decimal subtotal
    decimal shipping_fee
    decimal discount
    decimal total
    smallint item_count
    varchar shipping_city
    char shipping_country
    datetime created_at
    datetime updated_at
  }
  users {
    bigint id PK
    enum role
    int store_id FK
    bigint customer_id FK
    varchar email
    varchar password_hash
    datetime created_at
  }
  idempotency_keys {
    int store_id PK,FK
    varchar idem_key PK
    bigint user_id FK
    char request_hash
    bigint order_id FK
    datetime created_at
  }
  products {
    bigint id PK
    int tenant_id
    int store_id FK
    varchar sku
    varchar title
    varchar category
    decimal price
    int stock_qty
    tinyint is_active
    datetime created_at
    datetime updated_at
  }
  order_items {
    bigint id PK
    int tenant_id
    bigint order_id FK
    bigint product_id FK
    smallint quantity
    decimal unit_price
    decimal line_total
  }
  payments {
    bigint id PK
    int tenant_id
    bigint order_id FK
    enum provider
    enum status
    decimal amount
    char currency
    varchar provider_ref
    datetime created_at
  }
  schema_migrations {
    varchar version PK
    char checksum
    varchar applied_by
    datetime applied_at
  }
  shards {
    tinyint shard_id PK
    varchar name
    enum status
    bigint id_base
  }
  shard_map {
    int store_id PK,FK
    tinyint shard_id FK
    enum state
    int version
    datetime updated_at
  }
  store_order_seq {
    int store_id PK,FK
    bigint next_seq
  }
  store_shard_state {
    int store_id PK,FK
    enum state
    int version
    tinyint moved_to
    datetime updated_at
  }
  stores ||--o{ customers : "fk_customers_store"
  orders ||--o{ idempotency_keys : "fk_idem_order"
  stores ||--o{ idempotency_keys : "fk_idem_store"
  users ||--o{ idempotency_keys : "fk_idem_user"
  orders ||--o{ order_items : "fk_items_order"
  products ||--o{ order_items : "fk_items_product"
  customers ||--o{ orders : "fk_orders_customer"
  stores ||--o{ orders : "fk_orders_store"
  orders ||--o{ payments : "fk_payments_order"
  stores ||--o{ products : "fk_products_store"
  shards ||--o{ shard_map : "fk_shard_map_shard"
  stores ||--o{ shard_map : "fk_shard_map_store"
  stores ||--o{ store_order_seq : "fk_seq_store"
  stores ||--o{ store_shard_state : "fk_sss_store"
  tenants ||--o{ stores : "fk_stores_tenant"
  customers |o--o{ users : "fk_users_customer"
  stores |o--o{ users : "fk_users_store"
  tenants ||..o{ customers : "tenant_id (no FK)"
  tenants ||..o{ events : "tenant_id (no FK)"
  stores ||..o{ events : "store_id (no FK)"
  customers ||..o{ events : "customer_id (no FK)"
  products ||..o{ events : "product_id (no FK)"
  orders ||..o{ events : "order_id (no FK)"
  tenants ||..o{ order_items : "tenant_id (no FK)"
  tenants ||..o{ orders : "tenant_id (no FK)"
  tenants ||..o{ payments : "tenant_id (no FK)"
  tenants ||..o{ products : "tenant_id (no FK)"
```

## Our tables and the original ones

| Table | Origin |
|---|---|
| `tenants` | original data set |
| `stores` | original data set |
| `customers` | original data set |
| `events` | original, rebuilt partitioned by month (015-018) |
| `orders` | original data set |
| `users` | added by Souqly (migration 001) |
| `idempotency_keys` | added by Souqly (migration 003) |
| `products` | original data set |
| `order_items` | original data set |
| `payments` | original data set |
| `schema_migrations` | added by Souqly (migration 000) |
| `shards` | added by Souqly (migration 020 (X1)) |
| `shard_map` | added by Souqly (migration 020 (X1)) |
| `store_order_seq` | added by Souqly (migration 002) |
| `store_shard_state` | added by Souqly (migration 021 (X1)) |

- `users`: the logins (merchant, customer, platform admin); a customer login points at its `customers` row, the admin
  has no store.
- `store_order_seq`: one row per store, the gap-free order-number sequence the checkout locks (T04).
- `idempotency_keys`: one row per checkout request key, so a repeated request returns the first order (T04).
- `schema_migrations`: which migrations ran, with checksums (`db/schema/migrate.js`).
- After X1: `shards` and `shard_map` (directory, global DB) and `store_shard_state` (the fence, on every shard).

## Foreign keys and migrations 012-014

- `fk_orders_store` (orders.store_id → stores): **the constraint is in place.** Migration 012 changed the index behind it, not the constraint (see below).
- `fk_items_order` (order_items.order_id → orders): **the constraint is in place.** Migration 013/014 changed the index behind it, not the constraint (see below).

- **012** dropped the *index* `fk_orders_store (store_id)` that MySQL had created for the FK, and added
  `idx_orders_store_newest (store_id, created_at)`. After T02 five indexes start with `store_id`, so the FK is still
  backed by an index; the new one also gives the merchant's newest-orders page its `(created_at, id)` order.
- **013** dropped the *index* `fk_items_order (order_id)`, so the optimizer would use the covering index of 009, which
  also starts with `order_id`. It gained nothing measurable (+298 MB), so **014** re-added `fk_items_order` and
  dropped the covering index (T02 negative result).

Relations without a constraint (by column name): `customers.tenant_id → tenants`, `events.tenant_id → tenants`, `events.store_id → stores`, `events.customer_id → customers`, `events.product_id → products`, `events.order_id → orders`, `order_items.tenant_id → tenants`, `orders.tenant_id → tenants`, `payments.tenant_id → tenants`, `products.tenant_id → tenants`.
