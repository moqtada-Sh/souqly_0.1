import { storeOfSlug } from '../../db/shards.js';
import { withTransaction } from '../../db/tx.js';
import { AppError, MYSQL, isMysqlError } from '../../lib/errors.js';
import { signToken, type AuthUser, type Role } from '../../lib/jwt.js';
import type { Logger } from '../../lib/logger.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { trustedStoreId } from '../../lib/tenant.js';
import * as repo from './auth.repo.js';
import type { AdminLoginInput, LoginInput, RegisterInput } from './auth.schemas.js';

export interface PublicUser {
  id: number;
  role: Role;
  email: string;
  storeId: number | null;
  customerId: number | null;
}
export interface AuthResult {
  token: string;
  expiresAt: string;
  user: PublicUser;
}
export type LoginFailureReason = 'unknown_store' | 'unknown_user' | 'bad_password';

const invalid = () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid store, email or password');

function issue(user: AuthUser, email: string): AuthResult {
  const { token, expiresAt } = signToken(user);
  return {
    token,
    expiresAt,
    user: { id: user.id, role: user.role, email, storeId: user.storeId, customerId: user.customerId },
  };
}

/**
 * Store login (customers and merchants). Every failure is the same 401, and the unknown-store /
 * unknown-user paths still run a bcrypt comparison (dummy hash) so timing does not reveal accounts.
 * The token's store, tenant and customer come from the users/stores rows, never from the request.
 */
export async function login(
  input: LoginInput,
  onFailure: (reason: LoginFailureReason) => void,
): Promise<AuthResult> {
  const row = await repo.findLogin(input.storeSlug, input.email);
  const ok = await verifyPassword(input.password, row?.password_hash);
  if (!row || row.user_id === null || row.role === null || !ok || row.role === 'admin') {
    onFailure(!row ? 'unknown_store' : row.user_id === null ? 'unknown_user' : 'bad_password');
    throw invalid();
  }
  return issue(
    {
      id: row.user_id,
      role: row.role,
      storeId: row.store_id,
      tenantId: row.tenant_id,
      customerId: row.customer_id,
    },
    row.email ?? input.email,
  );
}

export async function adminLogin(
  input: AdminLoginInput,
  onFailure: (reason: LoginFailureReason) => void,
): Promise<AuthResult> {
  const row = await repo.findAdmin(input.email);
  const ok = await verifyPassword(input.password, row?.password_hash);
  if (!row || !ok) {
    onFailure(row ? 'bad_password' : 'unknown_user');
    throw invalid();
  }
  return issue({ id: row.id, role: 'admin', storeId: null, tenantId: null, customerId: null }, row.email);
}

/**
 * Customer self-registration: one transaction (customers row + users row, or nothing).
 * Never links a login to an EXISTING customers row by email: without email verification that would
 * let anyone take over a shopper's order history (docs/tenant-isolation.md).
 */
export async function register(
  input: RegisterInput,
  log?: Logger,
  deps: repo.RegisterRepo = repo.registerRepo,
): Promise<AuthResult> {
  // bcrypt is slow (~100 ms): hash before BEGIN so no lock is held while hashing.
  const passwordHash = await hashPassword(input.password);
  // X1 (flag on): the store's shard, so the transaction runs there and starts with its fence. Flag off: undefined.
  const routedStore = await storeOfSlug(input.storeSlug);
  try {
    return await withTransaction(
      async (conn) => {
        const store = await deps.storeForRegister(conn, input.storeSlug);
        if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
        const t = { storeId: trustedStoreId(store.id), tenantId: store.tenant_id };
        if (await deps.emailTaken(conn, t, input.email)) {
          throw new AppError(409, 'EMAIL_TAKEN', 'This email is already registered in this store');
        }
        const customerId = await deps.insertCustomer(conn, t, {
          email: input.email,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
          city: input.city,
          countryCode: store.country_code,
        });
        const userId = await deps.insertCustomerUser(conn, t, customerId, input.email, passwordHash);
        return issue(
          { id: userId, role: 'customer', storeId: store.id, tenantId: store.tenant_id, customerId },
          input.email,
        );
      },
      {
        label: 'register',
        ...(log ? { log } : {}),
        ...(routedStore === undefined ? {} : { storeId: routedStore }),
      },
    );
  } catch (err) {
    // A concurrent registration won the race: the UNIQUE key decided, the transaction rolled back.
    if (isMysqlError(err) && err.errno === MYSQL.DUP_ENTRY) {
      throw new AppError(409, 'EMAIL_TAKEN', 'This email is already registered in this store');
    }
    throw err;
  }
}

export async function me(user: AuthUser) {
  const row = await repo.findMe(user.id, user.storeId);
  if (!row) throw new AppError(401, 'TOKEN_INVALID', 'Account no longer exists');
  return {
    user: {
      id: row.id,
      role: row.role,
      email: row.email,
      storeId: row.store_id,
      customerId: row.customer_id,
    } satisfies PublicUser,
    store:
      row.store_id === null
        ? null
        : { id: row.store_id, slug: row.slug, name: row.name, currency: row.currency },
  };
}
