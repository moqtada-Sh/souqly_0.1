// T06: the events queries on the unpartitioned table (events_old) vs the partitioned one (events), same
// statements, same arguments, same indexes, so the only difference is partitioning.
//
//   node t06/measure.js [label]            → evidence/t06/measure_<label>_<stamp>.{md,json}
//
// Statements: dash_funnel and recently_viewed exactly as in db/t01/queries.js (the app's text), plus any
// variants listed in VARIANTS below (e.g. a proposed rewrite, measured before it is adopted). Arguments: the
// sets saved by the T02 bench for the same queries (evidence/t02/<key>/after.json), so the numbers line up
// with T02.
// Per statement × table × argument set: one cold run + RUNS warm runs; server time from
// performance_schema.events_statements_history (no network), median reported; ROWS_EXAMINED; EXPLAIN (the
// `partitions` column = the partitions the optimizer keeps after pruning) and EXPLAIN ANALYZE for set 1.
// Reads only. Refuses to run while the backup user is connected.
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, stamp, EVIDENCE_DIR } = require('../lib');
const QUERIES = require('../t01/queries');

const RUNS = Number(process.env.T06_RUNS || 5);
const LABEL = process.argv[2] || 'swap';
const HIST = `SELECT TIMER_WAIT, ROWS_EXAMINED, ROWS_SENT FROM performance_schema.events_statements_history
              WHERE THREAD_ID = PS_CURRENT_THREAD_ID() ORDER BY EVENT_ID DESC LIMIT 1`;
const T02 = path.join(EVIDENCE_DIR, 't02');
const argSets = (key) => JSON.parse(fs.readFileSync(path.join(T02, key, 'after.json'), 'utf8')).argSets;
const t01 = (name) => QUERIES.find((q) => q.name === name).sql;

const STATEMENTS = [
  { name: 'dash_funnel', sql: t01('dash_funnel'), args: argSets('events_store_occurred') },
  { name: 'recently_viewed', sql: t01('recently_viewed'), args: argSets('events_store_customer') },
];
// Proposed rewrites, measured side by side before they replace the T01 text.
// recently_viewed_90d: only views of the last 90 days before the store's data anchor (the same anchor as the
// dashboards: the store's newest order, merchant.STORE_ANCHOR), passed as a literal so the optimizer can prune.
const ANCHOR = 'SELECT MAX(created_at) AS a FROM orders WHERE store_id = ?';
const minus90 = (ts) => new Date(new Date(String(ts).slice(0, 19).replace(' ', 'T') + 'Z').getTime() - 90 * 86400000)
  .toISOString().slice(0, 19).replace('T', ' ');
const VARIANTS = [
  {
    name: 'recently_viewed_90d',
    sql: t01('recently_viewed').replace(" AND event_type = 'product_view' GROUP BY", " AND event_type = 'product_view' AND occurred_at >= ? GROUP BY"),
    argsFn: async (c) => {
      const out = [];
      for (const [store, customer] of argSets('events_store_customer')) {
        const [[r]] = await c.query(ANCHOR, [store]);
        out.push([store, customer, minus90(r.a)]);
      }
      return out;
    },
  },
];

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x) => Math.round(x * 100) / 100;
const onTable = (sql, table) => sql.replace(/\bFROM events\b/g, `FROM ${table}`);

async function main() {
  const c = await connect({ multipleStatements: true });
  const dir = ensureDir(path.join(EVIDENCE_DIR, 't06'));
  const st = stamp();
  try {
    const [[bk]] = await c.query("SELECT COUNT(*) AS n FROM information_schema.processlist WHERE user = 'souqly_backup'");
    if (Number(bk.n) > 0) throw new Error('the backup user is connected (nightly dump running): try again later');
    const [[parts]] = await c.query(
      "SELECT COUNT(*) AS n FROM information_schema.partitions WHERE table_schema = DATABASE() AND table_name = 'events' AND partition_name IS NOT NULL");
    for (const v of VARIANTS) {
      if (!v.sql.includes('occurred_at >= ?')) throw new Error(`${v.name}: rewrite did not apply`);
      v.args = await v.argsFn(c);
    }
    const results = [];
    const plans = [];
    for (const s of [...STATEMENTS, ...VARIANTS]) {
      for (const table of ['events_old', 'events']) {
        for (const [i, args] of s.args.entries()) {
          const sql = c.format(onTable(s.sql, table), args);
          const t = [];
          for (let r = 0; r <= RUNS; r++) {
            const res = await c.query(`${sql};\n${HIST}`);
            const h = res[0][1][0];
            t.push({ ms: Number(h.TIMER_WAIT) / 1e9, rows: Number(h.ROWS_EXAMINED), sent: Number(h.ROWS_SENT) });
          }
          const [cold, ...warm] = t;
          const [ex] = await c.query(`EXPLAIN ${sql}`);
          const row = {
            statement: s.name, table, set: i + 1, args, coldMs: r2(cold.ms), medianMs: r2(median(warm.map((x) => x.ms))),
            rowsExamined: warm[0].rows, rowsSent: warm[0].sent, key: ex[0].key, partitions: ex[0].partitions || null,
            partitionCount: ex[0].partitions ? ex[0].partitions.split(',').length : null, extra: ex[0].Extra,
          };
          results.push(row);
          console.log(`${s.name.padEnd(28)} ${table.padEnd(10)} set ${i + 1}: median ${row.medianMs} ms (cold ${row.coldMs}), rows ${row.rowsExamined}, partitions ${row.partitionCount ?? '-'}`);
          if (i === 0) {
            const [an] = await c.query(`EXPLAIN ANALYZE ${sql}`);
            plans.push(`## ${s.name} on ${table}, set 1 ${JSON.stringify(args)}\n\n${sql}\n\nEXPLAIN partitions: ${row.partitions ?? '(not partitioned)'}\n\n` +
              an.map((x) => Object.values(x)[0]).join('\n'));
          }
        }
      }
    }
    const fmt = (r) => `${r.medianMs} ms (cold ${r.coldMs}) · ${r.rowsExamined} rows · ${r.partitionCount ?? '—'}`;
    const lines = [];
    for (const s of [...STATEMENTS, ...VARIANTS]) {
      for (const [i, args] of s.args.entries()) {
        const a = results.find((r) => r.statement === s.name && r.table === 'events_old' && r.set === i + 1);
        const b = results.find((r) => r.statement === s.name && r.table === 'events' && r.set === i + 1);
        lines.push(`| ${s.name} | ${i + 1} \`${JSON.stringify(args)}\` | ${fmt(a)} | ${fmt(b)} | ${r2(b.medianMs - a.medianMs)} ms |`);
      }
    }
    const md = `# T06 — events_old (unpartitioned) vs events (partitioned, ${parts.n} partitions) — ${LABEL}\n\n` +
      `Measured ${new Date().toISOString()}. Same statements (db/t01/queries.js text), same arguments (T02 sets), same two ` +
      `secondary indexes on both tables. Server time (performance_schema), median of ${RUNS} warm runs.\n` +
      'Each cell: median (cold) · rows examined · partitions read (EXPLAIN `partitions`).\n\n' +
      '| statement | set | events_old | events (partitioned) | Δ median |\n|---|---|---|---|---|\n' + lines.join('\n') +
      `\n\nPlans: measure_${LABEL}_${st}_plans.txt\n`;
    fs.writeFileSync(path.join(dir, `measure_${LABEL}_${st}.md`), md);
    fs.writeFileSync(path.join(dir, `measure_${LABEL}_${st}.json`), JSON.stringify(results, null, 2) + '\n');
    fs.writeFileSync(path.join(dir, `measure_${LABEL}_${st}_plans.txt`), plans.join('\n\n') + '\n');
    console.log(`\n${md}`);
  } finally {
    await c.end();
  }
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
