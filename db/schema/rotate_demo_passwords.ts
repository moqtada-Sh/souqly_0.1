// Rotate the shared demo password after it was exposed (19 Dec 2026). DBA user from db/.env.
//
//   npx tsx schema/rotate_demo_passwords.ts          dry run: reads only, says which logins still use the old password
//   npx tsx schema/rotate_demo_passwords.ts --yes    rotates them in ONE transaction (all or nothing)
//
// Scope: every row of `users` whose hash matches the current DEMO_PASSWORD (bcrypt.compare per row). Those are the
// seeded logins (admin, merchants, demo + seeded customers); accounts made through /register keep their own password.
// The new password is generated here (24 random bytes, base64url), never printed and never logged. It is written to
//   backend/.env         DEMO_PASSWORD
//   frontend/.env.local  DEMO_SHOPPER_PASSWORD, DEMO_MERCHANT_PASSWORD, DEMO_ADMIN_PASSWORD
// before COMMIT; if the transaction fails both files are put back as they were. MySQL passwords are not touched.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import type { Connection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { connect, ensureDir, stamp, EVIDENCE_DIR } = require('../lib') as {
  connect: () => Promise<Connection>;
  ensureDir: (d: string) => string;
  stamp: () => string;
  EVIDENCE_DIR: string;
};

const ROOT = path.join(__dirname, '..', '..');
const BACKEND_ENV = path.join(ROOT, 'backend', '.env');
const FRONTEND_ENV = path.join(ROOT, 'frontend', '.env.local');
const YES = process.argv.includes('--yes');

const backendEnv = dotenv.parse(fs.readFileSync(BACKEND_ENV));
const OLD = backendEnv.DEMO_PASSWORD ?? '';
const COST = Number(backendEnv.BCRYPT_COST || 11);

interface UserRow extends RowDataPacket {
  id: number;
  role: string;
  store_id: number | null;
  password_hash: string;
}

const out: string[] = [];
const say = (s = '') => {
  console.log(s);
  out.push(s);
};

/** Replace (or append) KEY=value lines in an env file's text; values are never echoed. */
function setKeys(text: string, values: Record<string, string>): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let s = text;
  for (const [k, v] of Object.entries(values)) {
    const re = new RegExp(`^${k}=.*$`, 'm');
    s = re.test(s) ? s.replace(re, () => `${k}=${v}`) : `${s.replace(/\s*$/, '')}${eol}${k}=${v}${eol}`;
  }
  return s;
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.tmp-rotate`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

async function main(): Promise<void> {
  if (OLD.length < 8) throw new Error('DEMO_PASSWORD in backend/.env is not set');
  const conn = await connect();
  try {
    const [users] = await conn.query<UserRow[]>('SELECT id, role, store_id, password_hash FROM users ORDER BY id');
    const t0 = Date.now();
    const match: UserRow[] = [];
    for (const u of users) if (u.password_hash && (await bcrypt.compare(OLD, u.password_hash))) match.push(u);
    const byRole = (rows: UserRow[]) =>
      Object.entries(rows.reduce<Record<string, number>>((a, u) => ((a[u.role] = (a[u.role] ?? 0) + 1), a), {}))
        .map(([r, n]) => `${r} ${n}`)
        .join(', ');

    say(`# rotate_demo_passwords ${YES ? 'APPLY' : 'DRY RUN'} at ${new Date().toISOString()}`);
    say(`users: ${users.length} (${byRole(users)})`);
    say(`still on the exposed DEMO_PASSWORD: ${match.length} (${byRole(match)}); checked in ${Date.now() - t0} ms`);
    say(`others keep their own password: ${users.length - match.length}`);
    say(`statement, once per matching row, inside one transaction: UPDATE users SET password_hash = ? WHERE id = ?`);
    say(`new password: 24 random bytes base64url, bcrypt cost ${COST}, one salt per row; written to backend/.env and frontend/.env.local, not printed`);
    if (!YES) {
      say('\nDry run only: nothing written. Re-run with --yes to apply.');
      return;
    }

    const NEW = crypto.randomBytes(24).toString('base64url');
    const hashes = await Promise.all(match.map(() => bcrypt.hash(NEW, COST)));

    const beBefore = fs.readFileSync(BACKEND_ENV, 'utf8');
    const feBefore = fs.readFileSync(FRONTEND_ENV, 'utf8');
    await conn.beginTransaction();
    try {
      let n = 0;
      for (const [i, u] of match.entries()) {
        const [r] = await conn.query<ResultSetHeader>('UPDATE users SET password_hash = ? WHERE id = ?', [hashes[i], u.id]);
        n += r.affectedRows;
      }
      if (n !== match.length) throw new Error(`updated ${n} rows, expected ${match.length}`);
      writeAtomic(BACKEND_ENV, setKeys(beBefore, { DEMO_PASSWORD: NEW }));
      writeAtomic(FRONTEND_ENV, setKeys(feBefore, { DEMO_SHOPPER_PASSWORD: NEW, DEMO_MERCHANT_PASSWORD: NEW, DEMO_ADMIN_PASSWORD: NEW }));
      await conn.commit();
      say(`\nCOMMIT: ${n} rows updated; backend/.env and frontend/.env.local updated`);
    } catch (e) {
      await conn.rollback();
      fs.writeFileSync(BACKEND_ENV, beBefore);
      fs.writeFileSync(FRONTEND_ENV, feBefore);
      say('ROLLBACK: nothing written, env files restored');
      throw e;
    }
  } finally {
    await conn.end();
    if (YES && out.length) {
      const file = path.join(ensureDir(path.join(EVIDENCE_DIR, 'schema')), `rotate_demo_passwords_${stamp()}.txt`);
      fs.writeFileSync(file, out.join('\n') + '\n');
      console.log(`log: ${path.relative(ROOT, file)}`);
    }
  }
}

main().catch((e: { code?: string; message?: string }) => {
  console.error(`rotate FAILED: ${e.code ?? ''} ${e.message ?? String(e)}`);
  process.exitCode = 1;
});
