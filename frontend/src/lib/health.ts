// Health page helpers: the in-memory sample ring and the uptime text (pure, unit-tested).
import type { TFunction } from 'i18next';
import type { Health } from '@/api/types';

export const POLL_MS = 5000;
export const KEEP = 60;

export interface Sample {
  at: number;
  dbMs: number;
  redisMs: number;
  memoryMb: number;
  poolBusy: number;
  counters: Health['counters'];
}
/** Append a sample, keep the newest `keep`. Pure (unit-tested). */
export function pushSample(list: Sample[], h: Health, at: number, keep = KEEP): Sample[] {
  const pool = h.db.pool ?? {};
  const s: Sample = { at, dbMs: h.db.ms, redisMs: h.redis.ms, memoryMb: h.memoryMb, poolBusy: (pool.total ?? 0) - (pool.free ?? 0), counters: h.counters };
  return [...list, s].slice(-keep);
}

/** Uptime as "2 d 4 h", "3 h 12 min" or "45 s". */
export function uptime(s: number, t: TFunction): string {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return t('admin.hl.upDays', { d, h });
  if (h) return t('admin.hl.upHours', { h, m });
  if (m) return t('admin.hl.upMinutes', { m, s: s % 60 });
  return t('admin.hl.upSeconds', { s });
}
