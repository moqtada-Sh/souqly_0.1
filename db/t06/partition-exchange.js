// T06 partition maintenance demo: archive the oldest month with EXCHANGE PARTITION, then put it back.
//
//   node t06/partition-exchange.js          print the statements only (nothing runs)
//   node t06/partition-exchange.js --yes    run them → evidence/t06/exchange_<stamp>.txt
//
// EXCHANGE PARTITION swaps the rows of one partition with an empty non-partitioned table of the same shape.
// The swap itself exchanges the two tablespaces (no row is copied); what can cost is the validation (below). The retention path in production is: EXCHANGE to an archive table → dump
// or move that table → DROP it, then DROP PARTITION of the now-empty month. Here the month is exchanged back,
// so the demo ends with the data exactly as it started (checked by count + CRC of the month).
// The swap itself is metadata, but WITH VALIDATION (the default) first reads every row of the table being
// swapped in and checks it fits the partition's range: O(rows of that table). Going out, the archive table is
// empty (nothing to check); coming back it holds the month, so that EXCHANGE pays a scan of the month.
// WITHOUT VALIDATION skips the check (metadata only), safe only when the rows' origin is certain (e.g. the
// table was filled from this very partition and nobody wrote to it since). The demo keeps the default.
// Each EXCHANGE's server time (performance_schema) is logged.
// The swap takes an exclusive metadata lock on events for its few ms; lock_wait_timeout caps the wait at 10 s.
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, stamp, EVIDENCE_DIR } = require('../lib');

const HIST = `SELECT TIMER_WAIT FROM performance_schema.events_statements_history
              WHERE THREAD_ID = PS_CURRENT_THREAD_ID() ORDER BY EVENT_ID DESC LIMIT 1`;
const PART = 'p2024_08';
const ARCH = 'events_archive_2024_08';
const RANGE = "occurred_at < '2024-09-01'";
const CRC = `SELECT COUNT(*) AS n, COALESCE(BIT_XOR(CRC32(CONCAT_WS('|', id, tenant_id, store_id, IFNULL(customer_id, '-'), session_id,
  event_type, IFNULL(product_id, '-'), IFNULL(order_id, '-'), device, country_code, IFNULL(CAST(properties AS CHAR), '-'), occurred_at))), 0) AS crc`;

const STEPS = [
  { sql: 'SET SESSION lock_wait_timeout = 10' },
  { check: 'before', sql: `${CRC} FROM events PARTITION (${PART})` },
  { sql: `EXPLAIN SELECT COUNT(*) FROM events WHERE ${RANGE}`, explain: true },
  { sql: `CREATE TABLE ${ARCH} LIKE events` },
  { sql: `ALTER TABLE ${ARCH} REMOVE PARTITIONING` },
  { sql: `ALTER TABLE events EXCHANGE PARTITION ${PART} WITH TABLE ${ARCH}`, timed: 'exchange out' },
  { check: 'partition after exchange out', sql: `SELECT COUNT(*) AS n FROM events PARTITION (${PART})` },
  { check: 'archive after exchange out', sql: `${CRC} FROM ${ARCH}` },
  { sql: `ALTER TABLE events EXCHANGE PARTITION ${PART} WITH TABLE ${ARCH}`, timed: 'exchange back' },
  { check: 'after (must equal before)', sql: `${CRC} FROM events PARTITION (${PART})` },
  { check: 'archive after exchange back', sql: `SELECT COUNT(*) AS n FROM ${ARCH}` },
  { sql: `DROP TABLE ${ARCH}` },
];

async function main() {
  const yes = process.argv.includes('--yes');
  if (!yes) {
    STEPS.forEach((s, i) => console.log(`-- [${i + 1}]${s.check ? ` check: ${s.check}` : ''}\n${s.sql};`));
    console.log('\nDry run only. Re-run with --yes to apply.');
    return;
  }
  const c = await connect({ multipleStatements: true });
  const lines = [];
  const say = (s) => { console.log(s); lines.push(s); };
  const res = {};
  try {
    say(`# T06 EXCHANGE PARTITION demo — ${PART} ⇄ ${ARCH} — ${new Date().toISOString()}`);
    for (const s of STEPS) {
      const t = Date.now();
      let [r] = await c.query(s.timed ? `${s.sql};\n${HIST}` : s.sql);
      const ms = Date.now() - t;
      let server = '';
      if (s.timed) { server = `server ${(Number(r[1][0].TIMER_WAIT) / 1e9).toFixed(1)} ms, `; res[s.timed] = Number(r[1][0].TIMER_WAIT) / 1e9; r = r[0]; }
      if (s.explain) say(`${s.sql}\n  → partitions: ${r[0].partitions}, rows ${r[0].rows}`);
      else if (s.check) { res[s.check] = r[0]; say(`${s.check}: ${JSON.stringify(r[0])}`); }
      else say(`${s.sql}  (${server}${ms} ms round trip${s.timed ? `, ${s.timed}` : ''})`);
    }
    const ok = String(res.before.n) === String(res['after (must equal before)'].n) &&
      String(res.before.crc) === String(res['after (must equal before)'].crc) &&
      String(res.before.crc) === String(res['archive after exchange out'].crc) &&
      Number(res['partition after exchange out'].n) === 0 && Number(res['archive after exchange back'].n) === 0;
    say(ok ? 'RESULT: OK — the month left the table, sat in the archive table, and came back unchanged'
      : 'RESULT: MISMATCH — investigate before anything else');
    if (!ok) process.exitCode = 1;
  } finally {
    await c.end();
    const f = path.join(ensureDir(path.join(EVIDENCE_DIR, 't06')), `exchange_${stamp()}.txt`);
    fs.writeFileSync(f, lines.join('\n') + '\n');
    console.log(`log: ${path.relative(path.join(EVIDENCE_DIR, '..'), f)}`);
  }
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
