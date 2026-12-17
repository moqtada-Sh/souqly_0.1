// Authentication statements. Tenant rule: users is tenant-owned (store_id); stores/tenants are the
// tenant registry itself. Exceptions to "store_id = ?" are listed in tests/sql-tenant-guard.test.ts.
import { H } from '../db/hint.js';

/**
 * Login in ONE round trip (the SSH tunnel costs ~100 ms per statement): the store is named by its
 * UNIQUE slug and the user is looked up with uq_users_store_email (store_id, email) inside that store.
 * LEFT JOIN so an unknown user still returns the store row (both paths end in the same 401).
 */
export const LOGIN_LOOKUP = `SELECT ${H} s.id AS store_id, s.tenant_id, s.slug, u.id AS user_id, u.role, u.customer_id, u.email, u.password_hash FROM stores s LEFT JOIN users u ON u.store_id = s.id AND u.email = ? WHERE s.slug = ?`;

/** Platform admin: the only account without a store. */
export const ADMIN_BY_EMAIL = `SELECT ${H} id, role, email, password_hash FROM users WHERE role = 'admin' AND store_id IS NULL AND email = ?`;

/** /me: re-read the account by id AND by the token's store (<=> is NULL-safe, so it also matches admins). */
export const USER_BY_ID = `SELECT ${H} u.id, u.role, u.store_id, u.customer_id, u.email, s.tenant_id, s.slug, s.name, s.currency FROM users u LEFT JOIN stores s ON s.id = u.store_id WHERE u.id = ? AND u.store_id <=> ?`;

// ---------- register (one transaction, db/tx.ts) ----------

/** The store and its tenant's country (customers.country_code is NOT NULL). */
export const STORE_FOR_REGISTER = `SELECT ${H} s.id, s.tenant_id, s.slug, s.name, s.currency, t.country_code FROM stores s JOIN tenants t ON t.id = s.tenant_id WHERE s.slug = ?`;

/** Is the email already used in this store, as a customer or as a login? (UNIQUE keys catch races: errno 1062.) */
export const EMAIL_TAKEN_IN_STORE = `SELECT ${H} (SELECT COUNT(*) FROM customers WHERE store_id = ? AND email = ?) + (SELECT COUNT(*) FROM users WHERE store_id = ? AND email = ?) AS n`;

export const INSERT_CUSTOMER = `INSERT INTO customers (tenant_id, store_id, email, first_name, last_name, phone, city, country_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`;

export const INSERT_CUSTOMER_USER = `INSERT INTO users (role, store_id, customer_id, email, password_hash) VALUES ('customer', ?, ?, ?, ?)`;
