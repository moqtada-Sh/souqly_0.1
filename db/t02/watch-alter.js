// Watch an online ALTER TABLE from performance_schema while it runs (start it just before the migration).
//
//   node t02/watch-alter.js <label>          e.g. node t02/watch-alter.js 005_idx_events_store_customer
//
// - Turns ON the consumers events_stages_current + events_stages_history for the run (runtime only), and puts
//   them back to their previous state at the end. The stage/innodb/alter% instruments are already enabled.
// - Every 5 s: the ALTER's stage (read PK and internal sort → merge sort → insert → flush → log apply …),
//   WORK_COMPLETED / WORK_ESTIMATED (InnoDB's own progress estimate, in pages) and the statement's elapsed time.
// - Ends when an ALTER was seen and has finished, or after 60 min. Writes evidence/t02/alter_<label>_<stamp>.txt
//   with the progress lines and the duration of each stage.
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, stamp, EVIDENCE_DIR } = require('../lib');

const label = process.argv[2] || 'alter';
const POLL_MS = 5000;
const MAX_MS = 60 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const c = await connect();
  const lines = [];
  const say = (s) => { const l = `${new Date().toISOString()} ${s}`; console.log(l); lines.push(l); };
  const CONSUMERS = ['events_stages_current', 'events_stages_history'];
  const [prev] = await c.query('SELECT NAME, ENABLED FROM performance_schema.setup_consumers WHERE NAME IN (?)', [CONSUMERS]);
  try {
    await c.query("UPDATE performance_schema.setup_consumers SET ENABLED = 'YES' WHERE NAME IN (?)", [CONSUMERS]);
    say(`watching ALTER for ${label} (consumers ${CONSUMERS.join(', ')} ON for the run)`);
    const t0 = Date.now();
    let seen = null; // { thread }
    const stages = new Map(); // stage -> { first, last }
    while (Date.now() - t0 < MAX_MS) {
      const [rows] = await c.query(`
        SELECT s.THREAD_ID AS thread, s.EVENT_NAME AS stage, s.WORK_COMPLETED AS done, s.WORK_ESTIMATED AS est,
               ROUND(st.TIMER_WAIT / 1e12, 1) AS stmt_s, LEFT(st.SQL_TEXT, 90) AS sql_text
        FROM performance_schema.events_stages_current s
        LEFT JOIN performance_schema.events_statements_current st ON st.THREAD_ID = s.THREAD_ID
        WHERE s.EVENT_NAME LIKE 'stage/innodb/alter%'`);
      if (rows.length) {
        for (const r of rows) {
          seen = seen || { thread: r.thread, sql: r.sql_text };
          const name = String(r.stage).replace('stage/innodb/', '');
          const pct = r.est ? ((100 * Number(r.done)) / Number(r.est)).toFixed(1) : '?';
          const s = stages.get(name) || { first: Date.now() };
          s.last = Date.now();
          stages.set(name, s);
          say(`${name.padEnd(40)} ${String(r.done).padStart(10)}/${String(r.est).padEnd(10)} ${pct.padStart(5)} %  statement ${r.stmt_s} s`);
        }
      } else if (seen) {
        break; // the ALTER has finished
      } else if (Date.now() - t0 > 10 * 60 * 1000) {
        say('no ALTER seen in 10 min: stopping');
        break;
      }
      await sleep(POLL_MS);
    }
    if (seen) {
      // exact stage durations from the history of the ALTER's thread (10 most recent stages kept)
      const [hist] = await c.query(`
        SELECT EVENT_NAME AS stage, ROUND(TIMER_WAIT / 1e12, 1) AS s, WORK_COMPLETED AS done, WORK_ESTIMATED AS est
        FROM performance_schema.events_stages_history
        WHERE THREAD_ID = ? AND EVENT_NAME LIKE 'stage/innodb/alter%' ORDER BY EVENT_ID`, [seen.thread]);
      say(`ALTER finished: ${seen.sql}`);
      say('stage durations (events_stages_history):');
      let total = 0;
      for (const h of hist) {
        total += Number(h.s);
        say(`  ${String(h.stage).replace('stage/innodb/', '').padEnd(40)} ${String(h.s).padStart(7)} s  work ${h.done}/${h.est}`);
      }
      say(`  sum of InnoDB alter stages: ${total.toFixed(1)} s (statement total: see evidence/schema/migrate_up_*.txt)`);
      const [last] = await c.query(`
        SELECT ROUND(TIMER_WAIT / 1e12, 1) AS s, LEFT(SQL_TEXT, 90) AS sql_text FROM performance_schema.events_statements_history
        WHERE THREAD_ID = ? AND SQL_TEXT LIKE 'ALTER TABLE%' ORDER BY EVENT_ID DESC LIMIT 1`, [seen.thread]);
      if (last[0]) say(`  statement (events_statements_history): ${last[0].s} s`);
    }
  } finally {
    for (const p of prev) {
      await c.query('UPDATE performance_schema.setup_consumers SET ENABLED = ? WHERE NAME = ?', [p.ENABLED, p.NAME]);
    }
    say(`consumers restored: ${prev.map((p) => `${p.NAME}=${p.ENABLED}`).join(', ')}`);
    await c.end();
    const file = path.join(ensureDir(path.join(EVIDENCE_DIR, 't02')), `alter_${label}_${stamp()}.txt`);
    fs.writeFileSync(file, lines.join('\n') + '\n');
    console.log(`log: ${path.relative(path.join(EVIDENCE_DIR, '..'), file)}`);
  }
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
