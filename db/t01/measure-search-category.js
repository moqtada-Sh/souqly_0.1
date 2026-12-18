// Re-measure search_marketplace after adding `category` to its SELECT list (2026-12-18), and EXPLAIN the new
// product_view INSERT (partition pruning on events). Read-only: SELECTs and EXPLAINs only (EXPLAIN INSERT does
// not insert). Server time from performance_schema (the ~100 ms tunnel round trip is not in it).
//
//   node t01/measure-search-category.js        → evidence/t01/search_marketplace_category.md (+ .json)
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, EVIDENCE_DIR } = require('../lib');
const QUERIES = require('./queries');

const H = '/*+ MAX_EXECUTION_TIME(120000) */';
const OLD = `SELECT ${H} id, store_id, title, price FROM products WHERE is_active = 1 AND title LIKE ? ORDER BY price LIMIT 24`;
const NEW = QUERIES.find((q) => q.name === 'search_marketplace').sql;
const INSERT = QUERIES.writes.find((w) => w.name === 'product_view_insert').sql;
const WORDS = ['lamp', 'honey', 'watch', 'case', 'oak', 'linen', 'shoes', 'mask'];
const RUNS = 5;
const HIST = `SELECT TIMER_WAIT, ROWS_EXAMINED, ROWS_SENT FROM performance_schema.events_statements_history
              WHERE THREAD_ID = PS_CURRENT_THREAD_ID() AND SQL_TEXT LIKE 'SELECT /*+%' ORDER BY EVENT_ID DESC LIMIT 1`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x) => Math.round(x * 100) / 100;

async function main() {
  if (NEW === OLD) throw new Error('queries.js still has the old search_marketplace');
  const conn = await connect();
  const q = async (sql, args = []) => (await conn.query(sql, args))[0];
  try {
    const backup = await q("SELECT COUNT(*) AS n FROM information_schema.processlist WHERE user = 'souqly_backup'");
    if (Number(backup[0].n) > 0) throw new Error('backup user connected: not measuring during the nightly dump');

    const time = async (sql, w) => {
      await q(sql, [`%${w}%`]);
      const h = (await q(HIST))[0];
      return { ms: Number(h.TIMER_WAIT) / 1e9, examined: Number(h.ROWS_EXAMINED), sent: Number(h.ROWS_SENT) };
    };
    const rows = [];
    for (const w of WORDS) {
      await time(OLD, w); // warm (cold run not counted)
      await time(NEW, w);
      const o = [], n = [];
      for (let i = 0; i < RUNS; i++) { o.push(await time(OLD, w)); n.push(await time(NEW, w)); } // interleaved
      rows.push({ word: w, old: median(o.map((x) => x.ms)), new: median(n.map((x) => x.ms)), examined: n[0].examined, sent: n[0].sent, oldExamined: o[0].examined });
    }
    const planOld = await q(`EXPLAIN FORMAT=TRADITIONAL ${OLD}`, ['%lamp%']);
    const planNew = await q(`EXPLAIN FORMAT=TRADITIONAL ${NEW}`, ['%lamp%']);
    // EXPLAIN INSERT: which partition the row would go to (nothing is written)
    const ins = await q(`EXPLAIN ${INSERT}`, [201, 201, 1, '0'.repeat(32), 1, 'desktop', 'PS']);
    const now = (await q('SELECT UTC_TIMESTAMP(3) AS t'))[0].t;
    const parts = await q(
      `SELECT PARTITION_NAME, PARTITION_DESCRIPTION FROM information_schema.partitions
       WHERE table_schema = DATABASE() AND table_name = 'events' ORDER BY PARTITION_ORDINAL_POSITION DESC LIMIT 3`,
    );

    const tot = (k) => r2(median(rows.map((r) => r[k])));
    const md = [
      '# search_marketplace + category: re-measured (2026-12-18)',
      '',
      'Change: `category` added to the SELECT list of the marketplace search (the result cards draw the product art from it).',
      'Same predicate, same ORDER BY, same LIMIT: the plan is the same scan of `products`, one more column per row read.',
      '',
      `Server time (performance_schema), ${RUNS} interleaved runs per word after one warm-up, medians; souqly_dba, through the tunnel (not in these numbers).`,
      '',
      '| word | old ms | new ms | rows examined | rows sent |',
      '|---|---|---|---|---|',
      ...rows.map((r) => `| ${r.word} | ${r2(r.old)} | ${r2(r.new)} | ${r.examined} | ${r.sent} |`),
      `| **median** | **${tot('old')}** | **${tot('new')}** | | |`,
      '',
      'Plans (EXPLAIN, word "lamp"):',
      '',
      '```',
      `old: ${planOld.map((p) => `type=${p.type} key=${p.key} rows=${p.rows} Extra=${p.Extra}`).join(' | ')}`,
      `new: ${planNew.map((p) => `type=${p.type} key=${p.key} rows=${p.rows} Extra=${p.Extra}`).join(' | ')}`,
      '```',
      '',
      '## product_view INSERT: partition pruning (EXPLAIN only, nothing written)',
      '',
      '```sql',
      INSERT,
      '```',
      '',
      `UTC now: ${now} · EXPLAIN: ${ins.map((p) => `select_type=${p.select_type} table=${p.table} partitions=${p.partitions}`).join(' | ')}`,
      '',
      `Newest partitions: ${parts.map((p) => `${p.PARTITION_NAME} < ${p.PARTITION_DESCRIPTION}`).join(' · ')}`,
      '',
    ].join('\n');
    const dir = path.join(EVIDENCE_DIR, 't01');
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'search_marketplace_category.md'), md);
    fs.writeFileSync(path.join(dir, 'search_marketplace_category.json'), JSON.stringify({ rows, planOld, planNew, insertExplain: ins, now }, null, 2));
    console.log(md);
  } finally {
    await conn.end();
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
