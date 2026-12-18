import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool } from '../src/db/pool.js';
import { closeRedis } from '../src/redis.js';
import { captureLogs, runCases, setup, type CaseResult } from '../scripts/lib/isolation.js';
import { integrationReady } from './helpers.js';

const ready = await integrationReady('tenant isolation');
afterAll(async () => {
  await closeRedis();
  await closePool();
});

describe.skipIf(!ready)('tenant isolation (same cases as npm run proof:isolation)', () => {
  const logs = captureLogs();
  let results: CaseResult[] = [];

  it('runs the proof cases', async () => {
    const app = createApp();
    results = await runCases(app, await setup(app), logs);
    expect(results.length).toBe(18);
  }, 60_000);

  it.each([
    '1',
    '2',
    '3',
    '4',
    '5',
    '5c',
    '6',
    '7',
    '8a',
    '8b',
    '8c',
    '9',
    '10',
    '11',
    '12',
    '13',
    '14',
    '15',
  ])('case %s passes', (id) => {
    const r = results.find((x) => x.id === id);
    expect(r, `case ${id} did not run`).toBeDefined();
    expect(r?.pass, `${id} ${r?.attempt}: got ${r?.status} ${r?.code ?? ''} ${r?.extra ?? ''}`).toBe(true);
  });

  it('cross-store reads/writes answer 404, never 403 (existence is not confirmed)', () => {
    for (const id of ['2', '3', '4', '5', '11', '12'])
      expect(results.find((x) => x.id === id)?.status).toBe(404);
  });
});
