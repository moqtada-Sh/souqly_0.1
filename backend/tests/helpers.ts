import { config } from '../src/config.js';
import { getPool } from '../src/db/pool.js';

export const DEMO_SLUG = 'souqly-demo-store';

/**
 * Integration tests run against the real server through the SSH tunnel and touch only the demo store.
 * When the tunnel (or DEMO_PASSWORD) is missing they are skipped with this message instead of failing.
 */
export async function integrationReady(suite: string): Promise<boolean> {
  if (!config.DB_PASSWORD || !config.DEMO_PASSWORD) {
    console.warn(`[skip] ${suite}: DB_PASSWORD / DEMO_PASSWORD not set in backend/.env`);
    return false;
  }
  try {
    await getPool().query({ sql: 'SELECT 1', timeout: 5000 });
    return true;
  } catch (err) {
    const code = (err as { code?: string }).code ?? (err as Error).message;
    console.warn(`[skip] ${suite}: database not reachable (${code}). Is the SSH tunnel open?`);
    return false;
  }
}

export const demoPassword = (): string => config.DEMO_PASSWORD ?? '';
