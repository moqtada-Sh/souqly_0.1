// T06: a platform-wide admin report bounded by one month (no store filter), on events_old vs events.
//
//   node t06/measure-month.js [YYYY-MM]     default 2026-06 → evidence/t06/measure_month_<stamp>.md
//
// No index starts with occurred_at, so on the unpartitioned table this is a full scan of 44M rows; on the
// partitioned table the optimizer prunes to the one month's partition and scans only it. Reads only.
// Server time from performance_schema. One run first; if it takes over a minute (the full scan) that table is
// run once only, otherwise RUNS more runs and the median of those is reported.
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, stamp, EVIDENCE_DIR } = require('../lib');

const RUNS = 5;
const month = process.argv[2] || '2026-06';
const from = `${month}-01`;
const d = new Date(`${from}T00:00:00Z`);
d.setUTCMonth(d.getUTCMonth() + 1);
const to = d.toISOString().slice(0, 10);
const HIST = `SELECT TIMER_WAIT, ROWS_EXAMINED, ROWS_SENT FROM performance_schema.events_statements_history
              WHERE THREAD_ID = PS_CURRENT_THREAD_ID() ORDER BY EVENT_ID DESC LIMIT 1`;
const sqlOn = (t) => `SELECT /*+ MAX_EXECUTION_TIME(600000) */ event_type, COUNT(*) AS n FROM ${t} ` +
  `WHERE occurred_at >= '${from}' AND occurred_at < '${to}' GROUP BY event_type`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

async function main() {
  const c = await connect({ multipleStatements: true });
  const out = [];
  const say = (s) => { console.log(s); out.push(s); };
  try {
    const [[bk]] = await c.query("SELECT COUNT(*) AS n FROM information_schema.processlist WHERE user = 'souqly_backup'");
    if (Number(bk.n) > 0) throw new Error('the backup user is connected (nightly dump running): try again later');
    say(`# T06 — platform report for one month (${from} … ${to}), events_old vs events — ${new Date().toISOString()}\n`);
    const rows = [];
    const results = {};
    for (const t of ['events_old', 'events']) {
      const sql = sqlOn(t);
      const [ex] = await c.query(`EXPLAIN ${sql}`);
      const runs = [];
      let result;
      for (let i = 0; i <= RUNS; i++) {
        const res = await c.query(`${sql};\n${HIST}`);
        const h = res[0][1][0];
        result = res[0][0];
        runs.push({ ms: Number(h.TIMER_WAIT) / 1e9, rows: Number(h.ROWS_EXAMINED) });
        say(`${t} run ${i + 1}: ${(runs[i].ms / 1000).toFixed(2)} s, rows examined ${runs[i].rows}`);
        if (i === 0 && runs[0].ms > 60000) { say(`${t}: over a minute — run once only`); break; }
      }
      const warm = runs.length > 1 ? runs.slice(1) : runs;
      const parts = ex[0].partitions ? ex[0].partitions.split(',') : null;
      results[t] = JSON.stringify(result.map((r) => [r.event_type, String(r.n)]).sort());
      rows.push(`| ${t} | ${(runs[0].ms / 1000).toFixed(2)} s | ${runs.length > 1 ? `${(median(warm.map((x) => x.ms)) / 1000).toFixed(2)} s (median of ${warm.length})` : 'run once'} | ${runs[0].rows.toLocaleString('en')} | ${parts ? `${parts.length}: ${parts.join(',')}` : '(not partitioned)'} | ${ex[0].type} / ${ex[0].key ?? 'no index'} |`);
      const [an] = await c.query(`EXPLAIN FORMAT=TREE ${sql}`);
      say(`\n${t} plan:\n${Object.values(an[0])[0]}\n`);
    }
    say(`${sqlOn('<table>')}\n`);
    say('| table | first run | warm | rows examined | partitions read | access / key |\n|---|---|---|---|---|---|');
    rows.forEach((r) => say(r));
    const same = results.events_old === results.events;
    say(`\nResults identical on both tables: ${same ? 'yes' : '**NO**'} ${results.events}`);
    if (!same) process.exitCode = 1;
  } finally {
    await c.end();
    const f = path.join(ensureDir(path.join(EVIDENCE_DIR, 't06')), `measure_month_${stamp()}.md`);
    fs.writeFileSync(f, out.join('\n') + '\n');
    console.log(`written: ${path.relative(path.join(EVIDENCE_DIR, '..'), f)}`);
  }
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
