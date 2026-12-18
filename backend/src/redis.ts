import { Redis } from 'ioredis';
import { config } from './config.js';
import { logger } from './lib/logger.js';

// Redis holds carts and sessions only — never cached query results (project rule 1, until T02 is measured).
let redis: Redis | null = null;

export function getRedis(): Redis {
  if (redis) return redis;
  redis = new Redis(config.REDIS_URL, {
    lazyConnect: false,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    retryStrategy: (times) => Math.min(times * 200, 2000),
  });
  // Log state changes only, not every reconnect attempt.
  let down = false;
  redis.on('error', (err) => {
    if (!down) logger.warn({ err: err.message }, 'redis unavailable (retrying in background)');
    down = true;
  });
  redis.on('ready', () => {
    if (down) logger.info('redis reconnected');
    down = false;
  });
  return redis;
}

export async function closeRedis(): Promise<void> {
  if (!redis) return;
  const r = redis;
  redis = null;
  await r.quit().catch(() => r.disconnect());
}

/**
 * The client with its connection up. Commands are not queued while Redis is down (enableOfflineQueue:
 * false, so a dead Redis fails fast instead of piling up requests), so the first command after start-up
 * waits here for the connection, at most `timeoutMs`.
 */
export async function readyRedis(timeoutMs = 1000): Promise<Redis> {
  const r = getRedis();
  if (r.status === 'ready') return r;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      r.off('ready', onReady);
      reject(new Error(`redis not ready after ${timeoutMs} ms (status ${r.status})`));
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      resolve();
    };
    r.once('ready', onReady);
  });
  return r;
}
