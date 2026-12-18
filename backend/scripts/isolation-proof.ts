// Tenant isolation proof — one command, prints the table shown in the video, writes evidence.
//   npm run proof:isolation
// Output: evidence/tenant-isolation/<timestamp>/{report.md, requests.json, tenant-violations.log}
// Exit code 1 if any case fails. Writes can only ever target the demo store (see scripts/lib/isolation.ts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Before the app modules load: no console logging (the table is the output), warn+ goes to our sinks.
process.env.LOG_STDOUT = 'false';
process.env.LOG_LEVEL ??= 'info';

const { createApp } = await import('../src/app.js');
const { closePool } = await import('../src/db/pool.js');
const { closeRedis } = await import('../src/redis.js');
const iso = await import('./lib/isolation.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const stamp = new Date().toISOString().replace(/:/g, '-').replace(/\..+/, '');
const outDir = path.resolve(here, '..', '..', 'evidence', 'tenant-isolation', stamp);
fs.mkdirSync(outDir, { recursive: true });

const violationLines: string[] = [];
const logs = iso.captureLogs((raw) => {
  if (raw.includes('"tenant_violation_attempt"')) violationLines.push(raw);
});

const app = createApp();
let failed: number;
try {
  const s = await iso.setup(app);
  const results = await iso.runCases(app, s, logs);
  failed = results.filter((r) => !r.pass).length;

  const rows = results.map((r) => [
    r.id,
    r.actor,
    r.attempt,
    r.expected,
    `${r.status}${r.code ? ` ${r.code}` : ''}`,
    r.violationLogged === null ? '—' : r.violationLogged ? 'yes' : 'no',
    r.pass ? 'PASS' : 'FAIL',
  ]);
  const head = ['#', 'actor', 'attempt', 'expected', 'actual', 'violation log', 'result'];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (cells: string[]) => cells.map((c, i) => String(c).padEnd(widths[i] ?? 0)).join(' │ ');

  const actors = [
    `A   = merchant of the demo store (id ${s.demo.id}, ${s.demo.slug})`,
    `B   = merchant of store ${s.victim.id} (${s.victim.slug})`,
    'C   = demo customer shopper1@demo.souqly.test',
    `D   = real customer of ${s.d.storeSlug}`,
    'ADM = platform admin',
  ];
  console.log('\nSouqly — tenant isolation proof');
  actors.forEach((a) => console.log('  ' + a));
  console.log('\n' + line(head));
  console.log(widths.map((w) => '─'.repeat(w)).join('─┼─'));
  rows.forEach((r) => console.log(line(r.map(String))));
  console.log(
    `\n${results.length - failed}/${results.length} PASS · violation log lines: ${violationLines.length}`,
  );

  const md = [
    '# Tenant isolation proof',
    '',
    `Run: ${new Date().toISOString()} · command: \`npm run proof:isolation\` (backend/) · result: **${results.length - failed}/${results.length} PASS**`,
    '',
    ...actors.map((a) => `- ${a}`),
    '',
    'Writes may only target the demo store: the single write attempt (case 3) is a real-store merchant trying to change a demo product.',
    '',
    '| # | actor | attempt | expected | actual | violation log | result | request id | details |',
    '|---|---|---|---|---|---|---|---|---|',
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.actor} | ${r.attempt} | ${r.expected} | ${r.status}${r.code ? ` ${r.code}` : ''} | ${
          r.violationLogged === null ? '—' : r.violationLogged ? 'yes' : 'no'
        } | ${r.pass ? 'PASS' : '**FAIL**'} | \`${r.requestId}\` | ${r.extra} |`,
    ),
    '',
    '`tenant-violations.log` holds the matching log lines (one JSON object per line, joined by request id).',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'report.md'), md);
  fs.writeFileSync(
    path.join(outDir, 'requests.json'),
    JSON.stringify(
      results.map(({ id, method, path: p, status, code, ms, requestId }) => ({
        case: id,
        method,
        path: p,
        status,
        code,
        ms,
        requestId,
      })),
      null,
      2,
    ) + '\n',
  );
  fs.writeFileSync(path.join(outDir, 'tenant-violations.log'), violationLines.join('\n') + '\n');
  console.log(`evidence: ${path.relative(path.resolve(here, '..', '..'), outDir)}`);
} catch (err) {
  failed = 1;
  console.error(`proof FAILED to run: ${(err as Error).message}`);
} finally {
  await closeRedis();
  await closePool();
}
process.exitCode = failed ? 1 : 0;
