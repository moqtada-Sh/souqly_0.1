import { describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { dummyHash, hashPassword, verifyPassword } from '../src/lib/password.js';

describe('password', () => {
  it('hashes with the configured bcrypt cost and verifies', async () => {
    const h = await hashPassword('Correct horse 1');
    expect(h).toMatch(new RegExp(`^\\$2[aby]\\$${String(config.BCRYPT_COST).padStart(2, '0')}\\$`));
    expect(await verifyPassword('Correct horse 1', h)).toBe(true);
    expect(await verifyPassword('wrong horse 1', h)).toBe(false);
  });

  it('unknown user: returns false after a real bcrypt comparison (similar time)', async () => {
    await dummyHash(); // created once per process
    const h = await hashPassword('Correct horse 1');
    let t = performance.now();
    await verifyPassword('guess', h);
    const real = performance.now() - t;
    t = performance.now();
    expect(await verifyPassword('guess', null)).toBe(false);
    const dummy = performance.now() - t;
    // Same cost factor ⇒ same work. Generous bounds: CI timers are noisy.
    expect(dummy).toBeGreaterThan(real * 0.4);
    expect(dummy).toBeLessThan(real * 2.5);
  });
});
