// T03 guard: every SQL string exported from src/sql/ that touches a tenant-owned table must carry the
// tenant key (store_id = ? / store_id <=> ?), or be listed below with a reason. A forgotten tenant
// predicate fails the build instead of leaking data.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const TENANT_TABLES = ['customers', 'products', 'orders', 'order_items', 'payments', 'events', 'users'];
const MENTION = new RegExp(`\\b(?:FROM|JOIN|INTO|UPDATE)\\s+(${TENANT_TABLES.join('|')})\\b`, 'i');
const PREDICATE = /\b(?:\w+\.)?store_id\s*(?:=|<=>)\s*\?/i;

/** file:EXPORT → why it may skip the tenant key. Keep each one justified. */
const ALLOW: Record<string, string> = {
  'auth.ts:LOGIN_LOOKUP':
    'pre-auth login: the store is named by its unique slug in the same statement (u.store_id = s.id)',
  'auth.ts:ADMIN_BY_EMAIL': 'platform admin has no store (role = admin AND store_id IS NULL)',
  'security.ts:PRODUCT_OWNER': 'violation log only, after the 404 was decided; never returned to the client',
  'security.ts:ORDER_OWNER': 'violation log only, after the 404 was decided; never returned to the client',
  'checkout.ts:INSERT_ORDER_ITEMS':
    'order_items has no store_id column; rows belong to the order inserted in the same transaction (store_id = ?)',
  'checkout.ts:INSERT_PAYMENT':
    'payments has no store_id column; the order id comes from the same transaction (store_id = ?)',
  'admin.ts:ADMIN_DAILY_GMV': 'platform admin report, all tenants on purpose (admin role only, no store)',
  'admin.ts:ADMIN_DAILY_GMV_CURRENCY': 'platform admin report, all stores of one currency on purpose (admin role only)',
  'admin.ts:PLATFORM_ANCHOR': 'platform admin: newest order time (one PK row), admin role only',
  'catalog.ts:STORE_PRODUCT_COUNTS':
    'public store cards: store_id IN (the ids of the stores page just read), active products, a count only',
  'catalog.ts:STORE_PREVIEWS':
    'public store cards: store_id IN (the ids of the stores page just read), active products, public columns only',
  'catalog.ts:SEARCH_MARKETPLACE':
    'public marketplace search across all stores on purpose: active products only, public columns only',
  'search.ts:SEARCH_HYDRATE_MARKETPLACE':
    'X3: rows of the public marketplace search (ids ranked by Elasticsearch), active products, public columns only',
};

/** A statement violates the rule if a SELECT/UPDATE part touches a tenant table without the key. */
export function violates(sql: string): boolean {
  if (/^\s*INSERT\b/i.test(sql)) {
    const m = /INSERT\s+INTO\s+(\w+)\s*\(([^)]*)\)/i.exec(sql);
    const table = (m?.[1] ?? '').toLowerCase();
    return TENANT_TABLES.includes(table) && !/\bstore_id\b/i.test(m?.[2] ?? '');
  }
  // Each SELECT (outer query or subquery) is checked on its own.
  return sql.split(/\bSELECT\b/i).some((part) => MENTION.test(part) && !PREDICATE.test(part));
}

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'sql');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
const statements: { key: string; sql: string }[] = [];
for (const f of files) {
  const mod = (await import(pathToUrl(path.join(dir, f)))) as Record<string, unknown>;
  for (const [name, value] of Object.entries(mod)) {
    if (typeof value === 'string') statements.push({ key: `${f}:${name}`, sql: value });
  }
}
function pathToUrl(p: string) {
  return new URL(`file:///${p.replace(/\\/g, '/')}`).href;
}

describe('SQL tenant guard (src/sql)', () => {
  it('found the SQL modules', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(statements.length).toBeGreaterThan(5);
  });

  it.each(statements.map((s) => [s.key, s.sql] as const))('%s carries the tenant key', (key, sql) => {
    if (ALLOW[key]) return;
    expect(violates(sql), `${key} touches a tenant table without store_id = ?:\n${sql}`).toBe(false);
  });

  it('every allow-list entry still exists (no stale exceptions)', () => {
    const keys = new Set(statements.map((s) => s.key));
    expect(Object.keys(ALLOW).filter((k) => !keys.has(k))).toEqual([]);
  });

  it('the guard itself catches missing keys', () => {
    expect(violates('SELECT id FROM orders WHERE id = ?')).toBe(true);
    expect(violates('UPDATE products SET price = ? WHERE id = ?')).toBe(true);
    expect(
      violates(
        'SELECT (SELECT COUNT(*) FROM users WHERE email = ?) + (SELECT COUNT(*) FROM customers WHERE store_id = ?)',
      ),
    ).toBe(true);
    expect(violates('INSERT INTO customers (tenant_id, email) VALUES (?, ?)')).toBe(true);
    expect(violates('SELECT id FROM orders WHERE id = ? AND store_id = ?')).toBe(false);
    expect(violates('SELECT id FROM stores WHERE slug = ?')).toBe(false);
  });
});

describe('product_view insert (T03 rule 4)', () => {
  it('is checked by the guard and carries the tenant key columns, filled from the token', () => {
    const st = statements.find((x) => x.key === 'events.ts:INSERT_PRODUCT_VIEW');
    expect(st, 'events.ts:INSERT_PRODUCT_VIEW found').toBeDefined();
    expect(ALLOW['events.ts:INSERT_PRODUCT_VIEW']).toBeUndefined();
    const sql = st?.sql ?? '';
    expect(violates(sql)).toBe(false);
    expect(sql).toMatch(/\(tenant_id, store_id, customer_id,/);
  });
});
