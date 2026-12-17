import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { config } from '../config.js';

// Note: bcrypt uses the first 72 bytes of a password; longer inputs are accepted but only that prefix counts.

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, config.BCRYPT_COST);
}

// A hash of a random secret, made once per process at the configured cost. Comparing against it costs
// the same time as a real comparison, so "unknown email" and "wrong password" are indistinguishable.
let dummy: Promise<string> | null = null;
export function dummyHash(): Promise<string> {
  dummy ??= bcrypt.hash(randomBytes(24).toString('base64url'), config.BCRYPT_COST);
  return dummy;
}

/** Compare a password with a stored hash; with no hash (unknown user) burn the same time and return false. */
export async function verifyPassword(plain: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) {
    await bcrypt.compare(plain, await dummyHash());
    return false;
  }
  return bcrypt.compare(plain, hash);
}
