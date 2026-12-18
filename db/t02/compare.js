// T02 result: the full load test after the indexes vs T01-final (same script, same mix, same 20 rounds).
//
//   node t02/compare.js ../evidence/t01/app_before_<stamp> ../evidence/t01/app_after_t02_<stamp>
//
// Reads, in each folder: load/requests.csv (client side, per request) and all_app_statements.csv (server side,
// performance_schema digests). Writes evidence/t02/load_compare.md: one table per endpoint (client p50/p95
// before → after, target met?) and one per statement (total time, avg, rows examined per call).
const fs = require('fs');
const path = require('path');
const { EVIDENCE_DIR } = require('../lib');

// Targets from the project plan: store pages / checkout < 1 s, search / dashboards < 2 s.
const TARGET_MS = (endpoint) =>
  /dash|funnel|search|admin|recently/.test(endpoint) ? 2000 : 1000;

function csv(file) {
  const [head, ...rows] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  return rows.map((line) => {
    const cells = [];
    let cur = '', q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return Object.fromEntries(cols.map((c, i) => [c, cells[i]]));
  });
}
const pct = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : NaN; };
const f = (x) => (Number.isFinite(x) ? (x >= 100 ? x.toFixed(0) : x.toFixed(1)) : '—');
const ratio = (a, b) => (b > 0 && Number.isFinite(a) ? `${(a / b).toFixed(a / b >= 10 ? 0 : 1)}×` : '—');

function endpoints(dir) {
  const by = {};
  for (const r of csv(path.join(dir, 'load', 'requests.csv'))) (by[r.endpoint] ||= []).push(Number(r.ms));
  return by;
}
function statements(dir) {
  const out = {};
  for (const r of csv(path.join(dir, 'all_app_statements.csv'))) {
    const calls = Number(r.calls);
    out[r.name] = { calls, total: Number(r.total_s), avg: Number(r.avg_ms), rowsPerCall: Number(r.rows_examined) / Math.max(calls, 1) };
  }
  return out;
}

const [beforeDir, afterDir] = process.argv.slice(2).map((d) => path.resolve(d));
if (!beforeDir || !afterDir) throw new Error('usage: node t02/compare.js <app_before dir> <after dir>');
const eb = endpoints(beforeDir), ea = endpoints(afterDir);
const sb = statements(beforeDir), sa = statements(afterDir);

const L = [];
L.push('# T02 — full load test after the indexes vs T01-final', '',
  `Before: \`${path.relative(path.join(EVIDENCE_DIR, '..'), beforeDir)}\` · after: \`${path.relative(path.join(EVIDENCE_DIR, '..'), afterDir)}\``,
  'Same script (`backend/scripts/load-test.ts`), same mix (db/t01/queries.js), 20 rounds, 4 workers, digests reset before each run.', '',
  '## Per endpoint, client side (ms, includes the ~100 ms network round trip per statement)', '',
  '| endpoint | calls | p50 before | p50 after | p95 before | p95 after | p95 speed-up | target | met after |',
  '|---|---|---|---|---|---|---|---|---|');
const names = [...new Set([...Object.keys(eb), ...Object.keys(ea)])]
  .sort((x, y) => pct(eb[y] || [], 95) - pct(eb[x] || [], 95));
for (const n of names) {
  const b = eb[n] || [], a = ea[n] || [];
  const t = TARGET_MS(n);
  L.push(`| ${n} | ${a.length} | ${f(pct(b, 50))} | ${f(pct(a, 50))} | ${f(pct(b, 95))} | ${f(pct(a, 95))} | ${ratio(pct(b, 95), pct(a, 95))} | < ${t / 1000} s | ${pct(a, 95) < t ? 'yes' : '**no**'} |`);
}
const tb = Object.values(sb).reduce((s, x) => s + x.total, 0), ta = Object.values(sa).reduce((s, x) => s + x.total, 0);
L.push('', `## Per statement, server side (performance_schema digests; total database time ${tb.toFixed(1)} s → ${ta.toFixed(1)} s)`, '',
  '| statement | calls after | total s before | total s after | avg ms before | avg ms after | rows examined / call before → after |',
  '|---|---|---|---|---|---|---|');
const sn = [...new Set([...Object.keys(sb), ...Object.keys(sa)])].sort((x, y) => (sb[y]?.total ?? 0) - (sb[x]?.total ?? 0));
for (const n of sn) {
  const b = sb[n], a = sa[n];
  L.push(`| ${n} | ${a?.calls ?? '—'} | ${b ? b.total.toFixed(2) : '—'} | ${a ? a.total.toFixed(2) : '—'} | ${b ? f(b.avg) : '—'} | ${a ? f(a.avg) : '—'} | ${b ? Math.round(b.rowsPerCall) : '—'} → ${a ? Math.round(a.rowsPerCall) : '—'} |`);
}
const out = path.join(EVIDENCE_DIR, 't02', 'load_compare.md');
fs.writeFileSync(out, L.join('\n') + '\n');
console.log(L.join('\n'));
console.log(`\nwritten: ${path.relative(path.join(EVIDENCE_DIR, '..'), out)}`);
