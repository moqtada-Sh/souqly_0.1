import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { getPool } from '../../db/pool.js';
import { poolForStore, storeOfSlug } from '../../db/shards.js';
import type { Role } from '../../lib/jwt.js';
import type { TenantCtx } from '../../lib/tenant.js';
import * as SQL from '../../sql/auth.js';

export interface LoginRow extends RowDataPacket {
  store_id: number;
  tenant_id: number;
  slug: string;
  user_id: number | null;
  role: Role | null;
  customer_id: number | null;
  email: string | null;
  password_hash: string | null;
}
export interface AdminRow extends RowDataPacket {
  id: number;
  role: 'admin';
  email: string;
  password_hash: string;
}
export interface MeRow extends RowDataPacket {
  id: number;
  role: Role;
  store_id: number | null;
  customer_id: number | null;
  email: string;
  tenant_id: number | null;
  slug: string | null;
  name: string | null;
  currency: string | null;
}
export interface RegisterStoreRow extends RowDataPacket {
  id: number;
  tenant_id: number;
  slug: string;
  name: string;
  currency: string;
  country_code: string;
}

/** undefined ⇒ unknown store; row with user_id null ⇒ store exists, user does not. */
export async function findLogin(storeSlug: string, email: string): Promise<LoginRow | undefined> {
  // X1 (flag on): the same statement on the store's shard, which holds its users and a copy of stores
  const storeId = await storeOfSlug(storeSlug);
  const pool = storeId === undefined ? getPool() : await poolForStore(storeId);
  const [rows] = await pool.query<LoginRow[]>(SQL.LOGIN_LOOKUP, [email, storeSlug]);
  return rows[0];
}

export async function findAdmin(email: string): Promise<AdminRow | undefined> {
  const [rows] = await getPool().query<AdminRow[]>(SQL.ADMIN_BY_EMAIL, [email]);
  return rows[0];
}

/** storeId: the token's store (null for admin) — the row must belong to it. */
export async function findMe(userId: number, storeId: number | null): Promise<MeRow | undefined> {
  // the admin (no store) lives on the global DB; a store's users on its shard (flag off: the primary)
  const pool = storeId === null ? getPool() : await poolForStore(storeId);
  const [rows] = await pool.query<MeRow[]>(SQL.USER_BY_ID, [userId, storeId]);
  return rows[0];
}

// ---------- register: all run on the transaction's connection ----------

export async function storeForRegister(
  conn: PoolConnection,
  slug: string,
): Promise<RegisterStoreRow | undefined> {
  const [rows] = await conn.query<RegisterStoreRow[]>(SQL.STORE_FOR_REGISTER, [slug]);
  return rows[0];
}

export async function emailTaken(conn: PoolConnection, t: TenantCtx, email: string): Promise<boolean> {
  const [rows] = await conn.query<(RowDataPacket & { n: number | string })[]>(SQL.EMAIL_TAKEN_IN_STORE, [
    t.storeId,
    email,
    t.storeId,
    email,
  ]);
  return Number(rows[0]?.n ?? 0) > 0;
}

export interface NewCustomer {
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  city: string | null;
  countryCode: string;
}

export async function insertCustomer(conn: PoolConnection, t: TenantCtx, c: NewCustomer): Promise<number> {
  const [r] = await conn.query<ResultSetHeader>(SQL.INSERT_CUSTOMER, [
    t.tenantId,
    t.storeId,
    c.email,
    c.firstName,
    c.lastName,
    c.phone,
    c.city,
    c.countryCode,
  ]);
  return r.insertId;
}

export async function insertCustomerUser(
  conn: PoolConnection,
  t: TenantCtx,
  customerId: number,
  email: string,
  passwordHash: string,
): Promise<number> {
  const [r] = await conn.query<ResultSetHeader>(SQL.INSERT_CUSTOMER_USER, [
    t.storeId,
    customerId,
    email,
    passwordHash,
  ]);
  return r.insertId;
}

/** The functions register() uses, as one object so a test can inject a failure. */
export const registerRepo = { storeForRegister, emailTaken, insertCustomer, insertCustomerUser };
export type RegisterRepo = typeof registerRepo;
