import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Real environment variables win over the file; the file is optional (tests set env directly).
dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  // false: no console output (tests, the isolation proof); sinks can still be attached (lib/logger.ts).
  LOG_STDOUT: bool.default(true),
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:5173')
    .transform((s) =>
      s
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ),

  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(13306),
  DB_NAME: z.string().min(1).default('shopdb_full'),
  DB_USER: z.string().min(1).default('souqly_app'),
  DB_PASSWORD: z.string().default(''),
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: bool.default(true),
  DB_MAX_EXECUTION_MS: z.coerce.number().int().min(100).max(600_000).default(120_000),
  // X2 replica (read/write split for the admin GMV report only, db/replica.ts). Unset: everything reads the primary.
  DB_REPLICA_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  DB_REPLICA_POOL_SIZE: z.coerce.number().int().min(1).max(10).default(2),
  // Longest wait for the replica to reach the primary's GTID set before the primary answers instead (seconds).
  // 1 s: the admin report's target is < 2 s and the wait is paid in full when the replica lags (db/replica.ts).
  REPLICA_LAG_GUARD_S: z.coerce.number().min(0).max(30).default(1),

  // X1 sharding (docs/sharding.md). false: one database, nothing below is read and no code path changes.
  // true: the directory (shard_map on shard 0) routes each store, every write transaction checks the fence,
  // and the admin GMV report reads every shard (scatter-gather).
  SHARDING_ENABLED: bool.default(false),
  // Shard 1: a third mysqld on the same host (port 3308; 13308 through the tunnel). Same user souqly_app, its own
  // password, TLS required by the server (require_secure_transport).
  DB_SHARD1_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  DB_SHARD1_PASSWORD: z.string().default(''),
  DB_SHARD_POOL_SIZE: z.coerce.number().int().min(1).max(20).default(4),
  // Directory cache: full refresh at most this old; a Redis message (souqly:shard_map) refreshes at once.
  SHARD_DIRECTORY_TTL_MS: z.coerce.number().int().min(100).max(60_000).default(5000),

  REDIS_URL: z.string().url().default('redis://127.0.0.1:6379'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('2h'),
  BCRYPT_COST: z.coerce.number().int().min(10).max(12).default(11),

  TX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
  TX_BACKOFF_BASE_MS: z.coerce.number().int().min(1).max(2000).default(25),
  // Checkout pool (multi-statement batches, see db/pool.ts) and its lock wait (seconds; server default is 50).
  DB_BATCH_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(8),
  DB_TX_LOCK_WAIT_S: z.coerce.number().int().min(1).max(60).default(5),

  // Cart (Redis) and checkout.
  CART_TTL_DAYS: z.coerce.number().int().min(1).max(60).default(7),
  CART_MAX_LINES: z.coerce.number().int().min(1).max(200).default(50),
  // Simulated payments: allows { simulate: "decline" } in the checkout body (tests, T04 demo). Off in production.
  PAYMENT_SIMULATION: bool.optional(),
  // End of the admin report window (YYYY-MM-DD). Unset: the platform's newest order. The dataset ends on
  // 2026-09-12; demo checkouts are dated today, so the demo sets this to keep the 30-day window on real data.
  REPORT_ANCHOR: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(600),
  // Login endpoints: attempts per (IP, email) per window.
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(300_000),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  // POST /events/product-view: per signed-in shopper per window (the client already sends one per product).
  PRODUCT_VIEW_RATE_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  PRODUCT_VIEW_RATE_MAX: z.coerce.number().int().min(1).default(30),

  DEMO_PASSWORD: z.string().optional(),

  // X3 search. mysql (default): the T01 LIKE statements. es: Elasticsearch ranks, MySQL returns the rows
  // (store_id predicate kept), with the LIKE statements as the fallback when ES is slow, down or unconfigured.
  SEARCH_ENGINE: z.enum(['mysql', 'es']).default('mysql'),
  ES_URL: z.string().url().default('http://127.0.0.1:9200'),
  ES_USER: z.string().default('souqly_api'),
  // Unset: no Elasticsearch at all (no search, no write-through, no search logs).
  ES_PASSWORD: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  ES_TIMEOUT_MS: z.coerce.number().int().min(20).max(5000).default(300),
});

export type Config = z.infer<typeof EnvSchema>;

function loadConfig(): Config {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Name the variables only; never echo their values (they may be secrets).
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid backend configuration (check backend/.env):\n${problems}`);
  }
  return Object.freeze(parsed.data);
}

export const config: Config = loadConfig();
