import type { RowDataPacket } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { preferReplica, type ReadDeps } from '../src/db/replica.js';

// X2 read/write split decision (db/replica.ts), driven with fakes: no database needed.
const R = [{ src: 'replica' }] as unknown as RowDataPacket[];
const P = [{ src: 'primary' }] as unknown as RowDataPacket[];
function deps(over: Partial<ReadDeps> = {}): ReadDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    primaryGtid: async () => (calls.push('gtid'), '48b0c255-e6b7-11f1-94ec-92000a90608f:1-13'),
    replicaWait: async () => (calls.push('wait'), 0),
    onReplica: async () => (calls.push('replica'), R),
    onPrimary: async () => (calls.push('primary'), P),
    ...over,
  };
}

describe('admin report read/write split', () => {
  it('reads the replica when it has applied the primary GTID set', async () => {
    const d = deps();
    const r = await preferReplica(d, true, 5);
    expect(r).toMatchObject({ target: 'replica', reason: 'ok', rows: R });
    expect(d.calls).toEqual(['gtid', 'wait', 'replica']);
  });

  it('falls back to the primary when the replica is behind past the guard', async () => {
    let asked = -1;
    const d = deps({ replicaWait: async (_g, t) => ((asked = t), 1) });
    const r = await preferReplica(d, true, 5);
    expect(asked).toBe(5);
    expect(r).toMatchObject({ target: 'primary', reason: 'lag_guard', rows: P });
  });

  it('falls back to the primary on a replica error (down, tunnel without 13307)', async () => {
    const d = deps({
      replicaWait: async () => Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:13307')),
    });
    expect(await preferReplica(d, true, 5)).toMatchObject({
      target: 'primary',
      reason: 'replica_error',
      rows: P,
    });
    const e = deps({ onReplica: async () => Promise.reject(new Error('query timeout')) });
    expect(await preferReplica(e, true, 5)).toMatchObject({ target: 'primary', reason: 'replica_error' });
  });

  it('never touches the replica when it is not configured', async () => {
    const d = deps();
    const r = await preferReplica(d, false, 5);
    expect(r).toMatchObject({ target: 'primary', reason: 'not_configured' });
    expect(d.calls).toEqual(['primary']);
  });
});
