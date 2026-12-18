// T06: copy events → events_p (the partitioned table of migration 015), in primary-key chunks, then verify.
//
//   node t06/copy-events.js                 plan only: rows, chunks, what it would run (reads only)
//   node t06/copy-events.js --yes           copy (resumable: starts after MAX(id) already in events_p)
//   node t06/copy-events.js --verify        compare events and events_p month by month (count, SUM(id), CRC of
//                                           every column) for ids <= the copied max → evidence/t06/verify_*.md
// Options: --chunk 200000 (ids per INSERT … SELECT, one autocommit transaction each), --pause-ms 200,
//          --stop-at 00:15 (UTC: no chunk starts between this time and 01:00, the nightly backup window)
//
// Each chunk is `INSERT INTO events_p SELECT * FROM events WHERE id > ? AND id <= ?`: a PK range read on
// events, one short transaction, so the app is never blocked and a failure loses at most one chunk (rerun
// resumes). Rows the app inserts after the copy started are caught up by the swap (migration 017).
// The session runs at READ COMMITTED: with binlog_format=ROW, INSERT … SELECT then reads events as a consistent
// (non-locking) read and takes no shared next-key locks on it, so the app's inserts into events never wait.
// Resumable: a stop (Ctrl-C, error, backup window) loses at most the open chunk; the rerun starts after
// MAX(id) of events_p (chunks commit in id order, so every id <= that max is already copied).
// Refuses to start, and stops between chunks, while the nightly backup user is connected or inside the backup
// window. Space (tablespace files, binary logs) is logged before and after. Log: evidence/t06/copy_<stamp>.txt
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, stamp, EVIDENCE_DIR } = require('../lib');

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? Number(argv[i + 1]) : d; };
const CHUNK = opt('chunk', 200000);
const PAUSE = opt('pause-ms', 200);
const YES = argv.includes('--yes');
const VERIFY = argv.includes('--verify');
const STOP_AT = argv.includes('--stop-at') ? argv[argv.indexOf('--stop-at') + 1] : '00:15';
// true inside [STOP_AT, 01:00) UTC: the nightly dump starts at 00:30 and takes ~5 minutes.
function inBackupWindow(d = new Date()) {
  const [h, m] = STOP_AT.split(':').map(Number);
  const now = d.getUTCHours() * 60 + d.getUTCMinutes();
  const from = h * 60 + m;
  return from < 60 ? now >= from && now < 60 : now >= from || now < 60; // window may start before midnight
}
async function backupRunning(c) {
  const [[bk]] = await c.query("SELECT COUNT(*) AS n FROM information_schema.processlist WHERE user = 'souqly_backup'");
  return Number(bk.n) > 0;
}
// Space as MySQL sees it (df -h on the server is taken by the operator before and after).
async function space(c) {
  const [ts] = await c.query("SELECT name, ROUND(file_size / 1048576) AS mb FROM information_schema.innodb_tablespaces WHERE name LIKE 'shopdb_full/events%' ORDER BY name");
  const [bl] = await c.query('SHOW BINARY LOGS');
  const events = ts.filter((t) => t.name === 'shopdb_full/events').reduce((a, t) => a + Number(t.mb), 0);
  const parts = ts.filter((t) => t.name.startsWith('shopdb_full/events_p')).reduce((a, t) => a + Number(t.mb), 0);
  const binlog = bl.reduce((a, b) => a + Number(b.File_size), 0) / 1048576;
  return `events.ibd ${events} MB · events_p (${ts.length - 1} partition files) ${parts} MB · binary logs ${bl.length} files ${binlog.toFixed(0)} MB`;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const c = await connect();
  const dir = ensureDir(path.join(EVIDENCE_DIR, 't06'));
  const lines = [];
  const say = (s) => { console.log(s); lines.push(s); };
  try {
    const [[p]] = await c.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'events_p'");
    if (!Number(p.n)) throw new Error('events_p does not exist: apply migration 015 first');
    if (VERIFY) return await verify(c, dir);

    if (await backupRunning(c)) throw new Error('the backup user is connected (nightly dump running): try again later');
    if (YES && inBackupWindow()) throw new Error(`inside the backup window (${STOP_AT}-01:00 UTC): try again after the dump`);
    await c.query("SET SESSION transaction_isolation = 'READ-COMMITTED'");
    const [[iso]] = await c.query('SELECT @@SESSION.transaction_isolation AS iso, @@binlog_format AS fmt');
    say(`${new Date().toISOString()} session isolation ${iso.iso}, binlog_format ${iso.fmt}`);
    if (iso.iso !== 'READ-COMMITTED') throw new Error('could not set READ-COMMITTED');
    say(`space before: ${await space(c)}`);

    const [[src]] = await c.query('SELECT MIN(id) AS lo, MAX(id) AS hi FROM events');
    const [[dst]] = await c.query('SELECT COALESCE(MAX(id), 0) AS done FROM events_p');
    const start = Math.max(Number(dst.done), Number(src.lo) - 1);
    const end = Number(src.hi);
    const chunks = Math.ceil((end - start) / CHUNK);
    say(`events ids ${src.lo}..${end}; events_p has up to ${dst.done}; ${chunks} chunks of ${CHUNK} ids, pause ${PAUSE} ms`);
    if (!YES) { say('plan only: re-run with --yes to copy'); return; }

    const t0 = Date.now();
    let rows = 0;
    let stopped = null;
    for (let lo = start, i = 1; lo < end; lo += CHUNK, i++) {
      if (inBackupWindow()) { stopped = `backup window (${STOP_AT} UTC)`; break; }
      if (i % 10 === 0 && await backupRunning(c)) { stopped = 'backup user connected'; break; }
      const hi = Math.min(lo + CHUNK, end);
      const t = Date.now();
      const [r] = await c.query('INSERT INTO events_p SELECT * FROM events WHERE id > ? AND id <= ?', [lo, hi]);
      rows += r.affectedRows;
      const el = (Date.now() - t0) / 1000;
      const eta = (el / i) * (chunks - i);
      say(`${new Date().toISOString()} chunk ${i}/${chunks} ids (${lo}, ${hi}] ${r.affectedRows} rows ${Date.now() - t} ms · total ${rows} · ${el.toFixed(0)} s, ETA ${eta.toFixed(0)} s`);
      if (PAUSE) await sleep(PAUSE);
    }
    const [[now]] = await c.query('SELECT COALESCE(MAX(id), 0) AS done FROM events_p');
    if (stopped) say(`STOPPED before the next chunk: ${stopped}. ${rows} rows this run; events_p up to id ${now.done}. Rerun with --yes after the dump to resume.`);
    else say(`copy done: ${rows} rows in ${((Date.now() - t0) / 1000).toFixed(1)} s (events_p now up to id ${now.done}; source max at start ${end})`);
    say(`space after: ${await space(c)}`);
  } finally {
    await c.end();
    if (lines.length && (YES || VERIFY)) {
      const f = path.join(dir, `copy_${stamp()}.txt`);
      fs.writeFileSync(f, lines.join('\n') + '\n');
      console.log(`log: ${path.relative(path.join(EVIDENCE_DIR, '..'), f)}`);
    }
  }
}

// Month by month, for ids <= the max copied id: COUNT, SUM(id) and BIT_XOR of a CRC32 of every column.
async function verify(c, dir) {
  const [[m]] = await c.query('SELECT COALESCE(MAX(id), 0) AS hi FROM events_p');
  const hi = Number(m.hi);
  const crc = `BIT_XOR(CRC32(CONCAT_WS('|', id, tenant_id, store_id, IFNULL(customer_id, '-'), session_id, event_type,
      IFNULL(product_id, '-'), IFNULL(order_id, '-'), device, country_code, IFNULL(CAST(properties AS CHAR), '-'), occurred_at)))`;
  const q = (t) => `SELECT /*+ MAX_EXECUTION_TIME(1200000) */ DATE_FORMAT(occurred_at, '%Y-%m') AS m, COUNT(*) AS n,
      SUM(id) AS ids, ${crc} AS crc FROM ${t} WHERE id <= ? GROUP BY m ORDER BY m`;
  const t1 = Date.now();
  const [a] = await c.query(q('events'), [hi]);
  const ta = ((Date.now() - t1) / 1000).toFixed(1);
  const t2 = Date.now();
  const [b] = await c.query(q('events_p'), [hi]);
  const tb = ((Date.now() - t2) / 1000).toFixed(1);
  const bm = new Map(b.map((r) => [r.m, r]));
  let ok = true;
  const rows = a.map((r) => {
    const x = bm.get(r.m) || {};
    const same = String(r.n) === String(x.n) && String(r.ids) === String(x.ids) && String(r.crc) === String(x.crc);
    ok = ok && same;
    return `| ${r.m} | ${r.n} | ${x.n ?? '—'} | ${String(r.ids) === String(x.ids) ? 'equal' : '**differs**'} | ${String(r.crc) === String(x.crc) ? 'equal' : '**differs**'} | ${same ? 'OK' : '**MISMATCH**'} |`;
  });
  if (b.length !== a.length) ok = false;
  const md = `# T06 — events vs events_p, ids <= ${hi} (${new Date().toISOString()})\n\n` +
    `Read time: events ${ta} s, events_p ${tb} s. CRC = BIT_XOR(CRC32 of all 12 columns) per month.\n\n` +
    '| month | rows events | rows events_p | SUM(id) | CRC | result |\n|---|---|---|---|---|---|\n' + rows.join('\n') +
    `\n\n**${ok ? 'ALL MONTHS EQUAL' : 'MISMATCH — do not swap'}** (${a.length} months in events, ${b.length} in events_p)\n`;
  const f = path.join(dir, `verify_${stamp()}.md`);
  fs.writeFileSync(f, md);
  console.log(md);
  console.log(`written: ${path.relative(path.join(EVIDENCE_DIR, '..'), f)}`);
  if (!ok) process.exitCode = 1;
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
