import type { Health } from '@/api/types';
import { KEEP, pushSample, uptime } from './health';

const h = (n: number): Health => ({
  status: 'ok',
  uptimeS: n,
  db: { ok: true, ms: 100 + n, pool: { size: 10, total: 6, free: 4, queued: 0 } },
  redis: { ok: true, ms: 20 },
  counters: { queryTimeouts: 0, txRetries: 0, tenantViolationAttempts: n, loginFailures: 0 },
  memoryMb: 90,
});
const t = ((k: string, o: Record<string, number>) => `${k}:${JSON.stringify(o)}`) as never;

describe('pushSample', () => {
  it('appends a sample with busy pool connections = open - free', () => {
    const l = pushSample([], h(1), 1000);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ at: 1000, dbMs: 101, redisMs: 20, poolBusy: 2, memoryMb: 90 });
    expect(l[0]!.counters.tenantViolationAttempts).toBe(1);
  });
  it('keeps only the newest KEEP samples', () => {
    let l = pushSample([], h(0), 0);
    for (let i = 1; i < KEEP + 10; i++) l = pushSample(l, h(i), i);
    expect(l).toHaveLength(KEEP);
    expect(l[0]!.at).toBe(10);
    expect(l.at(-1)!.at).toBe(KEEP + 9);
  });
  it('treats a missing pool as zero busy', () => {
    const x = h(1);
    x.db.pool = {};
    expect(pushSample([], x, 0)[0]!.poolBusy).toBe(0);
  });
});

describe('uptime', () => {
  it('picks the largest unit', () => {
    expect(uptime(45, t)).toBe('admin.hl.upSeconds:{"s":45}');
    expect(uptime(125, t)).toBe('admin.hl.upMinutes:{"m":2,"s":5}');
    expect(uptime(3 * 3600 + 12 * 60, t)).toBe('admin.hl.upHours:{"h":3,"m":12}');
    expect(uptime(2 * 86400 + 4 * 3600 + 59, t)).toBe('admin.hl.upDays:{"d":2,"h":4}');
  });
});
