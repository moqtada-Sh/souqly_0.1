// Appendix "post-T01 statements": the statements the app gained after the T01 baseline (so they are not in the
// T01/T02 tables). For each one: the exact app SQL (read from backend/src/sql/*.ts, ${H} expanded), EXPLAIN
// (FORMAT=TREE) with the arguments the app sends, and its server time from performance_schema (5 runs after one
// warm-up; the ~100 ms tunnel round trip is not in it). Read-only: SELECTs and EXPLAINs.
// The product_view INSERT is not run here (it would write to events): EXPLAIN shows its partition, and its time
// is read from the statement digest summary, i.e. the inserts the app itself has made since the last digest reset.
// The digest folds the VALUES list into "?, ...", so the product_view insert and the cart-event insert (same table,
// same columns, one row each) share one digest; the checkout's order_placed insert (with order_id) is excluded.
//
//   node appendix/post-t01.js      → evidence/appendix/post-t01-statements.md (+ .json)
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, EVIDENCE_DIR } = require('../lib');

const H = '/*+ MAX_EXECUTION_TIME(120000) */';
const SQL_DIR = path.join(__dirname, '..', '..', 'backend', 'src', 'sql');
const RUNS = 5;
const HIST = `SELECT TIMER_WAIT, ROWS_EXAMINED, ROWS_SENT FROM performance_schema.events_statements_history
              WHERE THREAD_ID = PS_CURRENT_THREAD_ID() AND SQL_TEXT LIKE 'SELECT /*+%' ORDER BY EVENT_ID DESC LIMIT 1`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x) => Math.round(x * 100) / 100;

/** `export const NAME = \`...\`` from backend/src/sql/<file>.ts, as the app sends it. */
function appSql(file, name) {
  const src = fs.readFileSync(path.join(SQL_DIR, file), 'utf8');
  const m = new RegExp(`export const ${name} = \`([^\`]+)\`;`).exec(src);
  if (!m) throw new Error(`${file}:${name} not found`);
  return m[1].replace(/\$\{H\}/g, H);
}

async function main() {
  const conn = await connect();
  const q = async (sql, args = []) => (await conn.query(sql, args))[0];
  try {
    const backup = await q("SELECT COUNT(*) AS n FROM information_schema.processlist WHERE user = 'souqly_backup'");
    if (Number(backup[0].n) > 0) throw new Error('backup user connected: not measuring during the nightly dump');

    // arguments as the app builds them
    const firstPage = (await q('SELECT id FROM stores WHERE id > 0 ORDER BY id LIMIT 24')).map((r) => r.id); // GET /api/stores, page 1
    const anchor = async (store) => (await q('SELECT MAX(created_at) AS t FROM orders WHERE store_id = ?', [store]))[0].t;
    const dayStart = (t, days) => { const d = new Date(`${t.slice(0, 10)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - (days - 1)); return d.toISOString().slice(0, 19).replace('T', ' '); };
    const since1 = dayStart(await anchor(1), 30);
    const since201 = dayStart(await anchor(201), 30);
    const adminSince = dayStart('2026-09-12 23:59:59', 30); // REPORT_ANCHOR
    const adminUntil = '2026-09-12 23:59:59';

    const cases = [
      { file: 'catalog.ts', name: 'STORE_PRODUCT_COUNTS', endpoint: 'GET /api/stores (store cards: product counts)', added: 'F0, 18 Dec', args: [firstPage], argsText: `store ids of page 1 (${firstPage.length} stores)` },
      { file: 'catalog.ts', name: 'STORE_PREVIEWS', endpoint: 'GET /api/stores (store cards: 4 newest products)', added: 'F0, 18 Dec', args: [firstPage], argsText: `store ids of page 1 (${firstPage.length} stores)` },
      { file: 'merchant.ts', name: 'DASH_ACTIVE_CUSTOMERS', endpoint: 'GET /api/merchant/dashboard (active customers KPI)', added: 'F3, 18 Dec', args: [1, since1], argsText: `store 1 (most buyers), since ${since1}` },
      { file: 'merchant.ts', name: 'DASH_ACTIVE_CUSTOMERS', endpoint: 'same, demo store', args: [201, since201], argsText: `store 201, since ${since201}` },
      { file: 'admin.ts', name: 'ADMIN_CURRENCIES', endpoint: 'GET /api/admin/reports/daily (currency selector)', added: 'F4, 19 Dec', args: [], argsText: '—' },
      { file: 'admin.ts', name: 'ADMIN_DAILY_GMV_CURRENCY', endpoint: 'GET /api/admin/reports/daily (GMV of one currency)', added: 'F4, 19 Dec', args: [adminSince, adminUntil, 'ILS'], argsText: `${adminSince} .. ${adminUntil}, ILS (44 stores, the largest)` },
      { file: 'admin.ts', name: 'ADMIN_DAILY_GMV_CURRENCY', endpoint: 'same, smallest currency', args: [adminSince, adminUntil, 'INR'], argsText: `${adminSince} .. ${adminUntil}, INR (2 stores)` },
    ];

    const out = [];
    for (const c of cases) {
      const sql = appSql(c.file, c.name);
      const plan = (await q(`EXPLAIN FORMAT=TREE ${sql}`, c.args))[0].EXPLAIN;
      await q(sql, c.args); // warm-up, not counted
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        await q(sql, c.args);
        const h = (await q(HIST))[0];
        runs.push({ ms: Number(h.TIMER_WAIT) / 1e9, examined: Number(h.ROWS_EXAMINED), sent: Number(h.ROWS_SENT) });
      }
      out.push({ ...c, args: undefined, sql, plan, medianMs: r2(median(runs.map((r) => r.ms))), maxMs: r2(Math.max(...runs.map((r) => r.ms))), examined: runs[0].examined, sent: runs[0].sent });
      console.log(`${c.name} ${c.argsText}: ${r2(median(runs.map((r) => r.ms)))} ms`);
    }

    // product_view INSERT: EXPLAIN (nothing is written) + the digest of the app's own inserts
    const ins = appSql('events.ts', 'INSERT_PRODUCT_VIEW');
    const insPlan = await q(`EXPLAIN ${ins}`, [201, 201, 1, '0'.repeat(32), 1, 'desktop', 'PS']);
    const digest = await q(
      `SELECT COUNT_STAR AS n, AVG_TIMER_WAIT / 1e9 AS avg_ms, QUANTILE_95 / 1e9 AS p95_ms, MAX_TIMER_WAIT / 1e9 AS max_ms, FIRST_SEEN, LAST_SEEN
         FROM performance_schema.events_statements_summary_by_digest
        WHERE SCHEMA_NAME = DATABASE() AND DIGEST_TEXT LIKE 'INSERT INTO EVENTS (%' AND DIGEST_TEXT NOT LIKE '%order_id%'`,
    );

    const dir = ensureDir(path.join(EVIDENCE_DIR, 'appendix'));
    fs.writeFileSync(path.join(dir, 'post-t01-statements.json'), JSON.stringify({ measuredAt: new Date().toISOString(), cases: out, insert: { sql: ins, plan: insPlan, digest } }, null, 2));
    const md = [
      '# Appendix: post-T01 statements',
      '',
      `Measured ${new Date().toISOString()} · souqly_dba through the SSH tunnel · server time from performance_schema (no network in it) ·`,
      `${RUNS} runs after one warm-up per case · \`node db/appendix/post-t01.js\`.`,
      '',
      'These statements were added to the app after the T01 baseline (14–18 Dec), so they are not in the T01/T02 tables.',
      'Each carries the tenant predicate or is on the tenant-guard allow-list with its reason (`backend/tests/sql-tenant-guard.test.ts`).',
      '',
      '| statement | endpoint | arguments | median ms | max ms | rows examined | rows sent |',
      '|---|---|---|---|---|---|---|',
      ...out.map((c) => `| \`${c.name}\` | ${c.endpoint} | ${c.argsText} | **${c.medianMs}** | ${c.maxMs} | ${c.examined} | ${c.sent} |`),
      ...(digest[0]
        ? [`| \`INSERT_PRODUCT_VIEW\` | POST /api/events/product-view | the app's own single-row inserts into events: product_view + cart events share this digest (${digest[0].n} calls, ${String(digest[0].FIRST_SEEN).slice(0, 16)} → ${String(digest[0].LAST_SEEN).slice(0, 16)} UTC) | avg **${r2(Number(digest[0].avg_ms))}** · p95 ${r2(Number(digest[0].p95_ms))} | ${r2(Number(digest[0].max_ms))} | — | — |`]
        : ['| `INSERT_PRODUCT_VIEW` | POST /api/events/product-view | no app insert in the digest since the last reset | — | — | — | — |']),
      '',
      ...out.flatMap((c, i) => (out.findIndex((o) => o.name === c.name) === i
        ? [`## ${c.name}`, '', `Added: ${c.added} · \`backend/src/sql/${c.file}\``, '', '```sql', c.sql, '```', '']
        : []).concat([`EXPLAIN FORMAT=TREE (${c.argsText}):`, '', '```', c.plan.trimEnd(), '```', ''])),
      '## INSERT_PRODUCT_VIEW',
      '',
      'Added: F2, 18 Dec · `backend/src/sql/events.ts` · also in `db/t01/queries.js` (writes).',
      '',
      '```sql',
      ins,
      '```',
      '',
      `EXPLAIN (nothing is written): ${insPlan.map((p) => `select_type=${p.select_type} table=${p.table} partitions=${p.partitions}`).join(' | ')}`,
      '',
      'The row goes to the current month\'s partition only (events is RANGE-partitioned by month, T06): one append to that',
      'partition\'s clustered index plus its entries in the T02 secondary indexes (migrations 005, 006).',
      '',
      '## Notes',
      '',
      '- `ADMIN_DAILY_GMV_CURRENCY` reads stores (200 rows), then for each store of the currency a covering lookup on',
      '  `idx_orders_store_created` by `store_id` only: the join cannot use `created_at` as a range there, so all of',
      '  that store\'s orders are read and the window is a filter (rows examined above). It stays under the 2 s admin',
      '  target with no schema change; an index on `(currency, created_at, total)` would cut it to the window, but',
      '  that is a schema change and is not proposed.',
      '- GMV is reported per currency because the platform has 10 (`ADMIN_CURRENCIES`); the T01 `admin_daily_gmv` sum',
      '  mixed them. `stores.currency` = `orders.currency` for every order of the window (0 mismatches, checked 19 Dec).',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'post-t01-statements.md'), md);
    console.log('→ evidence/appendix/post-t01-statements.md');
  } finally {
    await conn.end();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
