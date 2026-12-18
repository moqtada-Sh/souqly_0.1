// T02: measure one index candidate before and after it is created (db/t02/indexes.js).
//
//   node t02/bench.js list                      the candidates and whether each index exists
//   node t02/bench.js <key> before              BEFORE the migration: query time, rows, plans, write cost, storage
//   (apply the index: npm run migrate:up -- --yes, after approval; the log has the build time)
//   node t02/bench.js <key> after               same measurements, then evidence/t02/<key>/summary.md
//                                               and the table evidence/t02/summary.md
//   node t02/bench.js <key> storage             re-read the storage into after.json (ANALYZE TABLE first)
//
// Query time = server time of the statement (performance_schema.events_statements_history.TIMER_WAIT), so
// the ~100 ms network round trip to the server does not hide the difference. One cold run, then `runs`
// timed runs per argument set: the median is reported, the cold run is noted.
// Write cost = the same writes before/after, inside ONE transaction on the demo store (201) that is ROLLED
// BACK (nothing stays; InnoDB does not reuse the AUTO_INCREMENT ids it handed out, so ids skip ≈ N).
// Storage = information_schema.tables index_length after − before, each read right after ANALYZE TABLE (souqly_dba cannot read
// mysql.innodb_index_stats; if it could, the per-index 'size' pages are used instead).
// Refuses to run while the backup user is connected (nightly dump).
const fs = require('fs');
const path = require('path');
const { connect, ensureDir, EVIDENCE_DIR } = require('../lib');
const QUERIES = require('../t01/queries');
const CANDIDATES = require('./indexes');

const DEMO_STORE = 201;
const WRITE_N = Number(process.env.T02_WRITE_N || 100);
const HIST = `SELECT TIMER_WAIT, ROWS_EXAMINED, ROWS_SENT, NO_INDEX_USED FROM performance_schema.events_statements_history
              WHERE THREAD_ID = PS_CURRENT_THREAD_ID() ORDER BY EVENT_ID DESC LIMIT 1`;

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const p95 = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]; };
const r1 = (x) => Math.round(x * 10) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;

async function main() {
  const [keyArg, phase] = process.argv.slice(2);
  const conn = await connect({ multipleStatements: true });
  const q = async (sql, args = []) => (await conn.query(sql, args))[0];
  try {
    await q('SET SESSION information_schema_stats_expiry = 0');
    if (keyArg === 'list' || !keyArg) return await list(q);
    const c = CANDIDATES.find((x) => x.key === keyArg);
    if (!c) throw new Error(`unknown key ${keyArg}: node t02/bench.js list`);
    if (phase === 'storage') return await refreshStorage(q, c);
    if (!['before', 'after'].includes(phase)) throw new Error('phase must be before, after or storage');

    const [bk] = await q("SELECT COUNT(*) AS n FROM information_schema.processlist WHERE user = 'souqly_backup'");
    if (Number(bk.n) > 0) throw new Error('the backup user is connected (nightly dump running): try again later');

    // drop: true = the migration REMOVES c.index (before: present, after: gone)
    const exists = await indexExists(q, c);
    const wantBefore = !!c.drop;
    if (phase === 'before' && exists !== wantBefore) throw new Error(`${c.index} ${exists ? 'already exists' : 'is missing'}: wrong state for "before"`);
    if (phase === 'after' && exists === wantBefore) throw new Error(`${c.index}: apply its migration first`);

    const dir = ensureDir(path.join(EVIDENCE_DIR, 't02', c.key));
    const beforeFile = path.join(dir, 'before.json');
    let argSets;
    if (phase === 'after') {
      if (!fs.existsSync(beforeFile)) throw new Error('no before.json: run the "before" phase first');
      argSets = JSON.parse(fs.readFileSync(beforeFile, 'utf8')).argSets;
    } else {
      argSets = await c.args(q);
    }
    console.log(`T02 ${c.key} — ${phase} (${c.index} ${exists ? 'present' : 'absent'})`);
    console.log(`argument sets: ${JSON.stringify(argSets)}`);

    const result = {
      key: c.key, phase, index: c.index, ddl: c.ddl, measuredAt: new Date().toISOString(), argSets,
      storage: await storage(q, c.table), queries: [], writes: null,
    };

    // ---- queries ----
    const runs = c.runs || 5;
    for (const qd of c.queries) {
      // a T01 name (db/t01/queries.js), or { name, sql } for an app statement outside the T01 mix
      const t01 = typeof qd === 'string' ? QUERIES.find((x) => x.name === qd) : qd;
      if (!t01) throw new Error(`${qd} not in db/t01/queries.js`);
      const name = t01.name;
      for (const [i, args] of argSets.entries()) {
        const sql = conn.format(t01.sql, args);
        const timed = [];
        for (let r = 0; r <= runs; r++) {
          const res = await conn.query(`${sql};\n${HIST}`);
          const h = res[0][1][0];
          timed.push({ ms: Number(h.TIMER_WAIT) / 1e9, rows: Number(h.ROWS_EXAMINED), sent: Number(h.ROWS_SENT), noIndex: Number(h.NO_INDEX_USED) });
        }
        const [cold, ...warm] = timed;
        const row = {
          query: name, set: i + 1, args, coldMs: r1(cold.ms), medianMs: r1(median(warm.map((x) => x.ms))),
          minMs: r1(Math.min(...warm.map((x) => x.ms))), rowsExamined: warm[0].rows, rowsSent: warm[0].sent, noIndexUsed: warm[0].noIndex,
        };
        result.queries.push(row);
        console.log(`  ${name} set ${i + 1}: median ${row.medianMs} ms (cold ${row.coldMs}), rows examined ${row.rowsExamined} → sent ${row.rowsSent}`);
        if (i === 0) {
          const [plan] = await conn.query(`EXPLAIN ANALYZE ${sql}`);
          fs.writeFileSync(path.join(dir, `explain_${phase}_${name}.txt`),
            `${c.key} ${phase} — ${name}, argument set 1 ${JSON.stringify(args)}\n\n${sql}\n\n` +
            plan.map((x) => Object.values(x)[0]).join('\n') + '\n');
        }
      }
    }

    // ---- write cost (rolled back) ----
    result.writes = await writeBench(conn, q, c.write);
    for (const w of result.writes) console.log(`  write ${w.op}: median ${w.medianMs} ms, p95 ${w.p95Ms} ms (n=${w.n})`);

    fs.writeFileSync(path.join(dir, `${phase}.json`), JSON.stringify(result, null, 2) + '\n');
    if (phase === 'after') {
      const before = JSON.parse(fs.readFileSync(beforeFile, 'utf8'));
      fs.writeFileSync(path.join(dir, 'summary.md'), summaryMd(c, before, result));
      writeOverall();
      console.log(`\n${fs.readFileSync(path.join(dir, 'summary.md'), 'utf8')}`);
    }
    console.log(`evidence: ${path.relative(path.join(EVIDENCE_DIR, '..'), dir)}`);
  } finally {
    await conn.end();
  }
}

// Re-read the storage of an index already measured (after.json) and regenerate the summaries.
async function refreshStorage(q, c) {
  const dir = path.join(EVIDENCE_DIR, 't02', c.key);
  const b = JSON.parse(fs.readFileSync(path.join(dir, 'before.json'), 'utf8'));
  const a = JSON.parse(fs.readFileSync(path.join(dir, 'after.json'), 'utf8'));
  a.storage = await storage(q, c.table);
  a.storageNote = `storage re-read ${new Date().toISOString()} after ANALYZE TABLE`;
  fs.writeFileSync(path.join(dir, 'after.json'), JSON.stringify(a, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'summary.md'), summaryMd(c, b, a));
  writeOverall();
  console.log(`${c.table}: index_length ${mb(b.storage.indexBytes)} → ${mb(a.storage.indexBytes)} MB`);
}

async function list(q) {
  for (const c of CANDIDATES) {
    const e = await indexExists(q, c);
    const done = fs.existsSync(path.join(EVIDENCE_DIR, 't02', c.key, 'after.json'));
    console.log(`${c.key.padEnd(30)} ${c.index.padEnd(34)} ${e ? 'present' : 'absent '} ${done ? 'measured' : ''}`);
  }
}

async function indexExists(q, c) {
  const [r] = await q('SELECT COUNT(*) AS n FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?', [c.table, c.index]);
  return Number(r.n) > 0;
}

async function storage(q, table) {
  // index_length in information_schema comes from the persistent statistics, which are not refreshed when an
  // index is added: ANALYZE TABLE first (statistics only, ~0.2 s on orders; no data or schema change).
  await q(`ANALYZE TABLE \`${table}\``);
  const [t] = await q('SELECT data_length AS dl, index_length AS il FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [table]);
  let perIndex = null;
  try {
    const rows = await q(`SELECT index_name, stat_value * @@innodb_page_size AS bytes FROM mysql.innodb_index_stats
                          WHERE database_name = DATABASE() AND table_name = ? AND stat_name = 'size' ORDER BY index_name`, [table]);
    perIndex = Object.fromEntries(rows.map((r) => [r.index_name, Number(r.bytes)]));
  } catch (e) { perIndex = { error: e.code || e.message }; }
  return { table, dataBytes: Number(t.dl), indexBytes: Number(t.il), perIndex };
}

// ---------------------------------------------------------------- write benchmark
async function writeBench(conn, q, spec) {
  const [store] = await q('SELECT id, tenant_id FROM stores WHERE id = ?', [DEMO_STORE]);
  const [cust] = await q('SELECT id FROM customers WHERE store_id = ? ORDER BY id LIMIT 1', [DEMO_STORE]);
  const [prod] = await q('SELECT id FROM products WHERE store_id = ? ORDER BY id LIMIT 1', [DEMO_STORE]);
  if (!store || !cust || !prod) throw new Error('demo store 201 with a customer and a product is required');
  const T = Number(store.tenant_id);
  const tag = Date.now().toString(36);
  const timeOne = async (sql, args) => {
    const res = await conn.query(`${conn.format(sql, args)};\n${HIST}`);
    return { ms: Number(res[0][1][0].TIMER_WAIT) / 1e9, insertId: res[0][0].insertId };
  };
  const out = [];
  await q('START TRANSACTION');
  try {
    const orderIds = [];
    const needOrders = spec.ops.some((o) => o !== 'insert_event' && o !== 'insert_customer');
    // orders first when any op needs them (items, updates)
    if (needOrders) {
      const ms = [];
      for (let i = 0; i < WRITE_N; i++) {
        const r = await timeOne(
          `INSERT INTO orders (tenant_id, store_id, customer_id, order_number, status, channel, currency, subtotal,
             shipping_fee, discount, total, item_count, shipping_city, shipping_country, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'pending', 'web', 'USD', 10.00, 0.00, 0.00, 10.00, 1, NULL, 'PS', NOW(), NOW())`,
          [T, DEMO_STORE, cust.id, `T02-${tag}-${i}`]);
        ms.push(r.ms);
        orderIds.push(r.insertId);
      }
      if (spec.ops.includes('insert_order')) out.push(stat('insert_order', ms));
    }
    for (const op of spec.ops) {
      if (op === 'insert_order') continue;
      const ms = [];
      for (let i = 0; i < WRITE_N; i++) {
        let r;
        if (op === 'update_order_status') {
          r = await timeOne("UPDATE orders SET status = 'paid', updated_at = NOW() WHERE id = ? AND store_id = ?", [orderIds[i], DEMO_STORE]);
        } else if (op === 'update_order_total') {
          r = await timeOne('UPDATE orders SET total = total + 1.00 WHERE id = ? AND store_id = ?', [orderIds[i], DEMO_STORE]);
        } else if (op === 'insert_order_item') {
          r = await timeOne('INSERT INTO order_items (tenant_id, order_id, product_id, quantity, unit_price, line_total) VALUES (?, ?, ?, 1, 10.00, 10.00)',
            [T, orderIds[i], prod.id]);
        } else if (op === 'insert_event') {
          r = await timeOne(`INSERT INTO events (tenant_id, store_id, customer_id, session_id, event_type, product_id, order_id, device, country_code, properties, occurred_at)
                             VALUES (?, ?, ?, ?, 'product_view', ?, NULL, 'desktop', 'PS', NULL, NOW(3))`,
            [T, DEMO_STORE, cust.id, `t02${tag}`.padEnd(32, '0').slice(0, 32), prod.id]);
        } else if (op === 'insert_customer') {
          r = await timeOne(`INSERT INTO customers (tenant_id, store_id, email, first_name, last_name, phone, city, country_code, created_at)
                             VALUES (?, ?, ?, 'T02', 'Bench', NULL, NULL, 'PS', NOW())`, [T, DEMO_STORE, `t02-${tag}-${i}@bench.souqly.test`]);
        } else throw new Error(`unknown write op ${op}`);
        ms.push(r.ms);
      }
      out.push(stat(op, ms));
    }
  } finally {
    await q('ROLLBACK');
  }
  return out;
}
const stat = (op, ms) => ({ op, n: ms.length, medianMs: r3(median(ms)), p95Ms: r3(p95(ms)) });

// ---------------------------------------------------------------- reports
const mb = (b) => (b / 1048576).toFixed(1);
function summaryMd(c, b, a) {
  const lines = [`# T02 — ${c.drop ? 'DROP ' : ''}${c.index} on ${c.table}`, '', `\`${c.ddl}\``, '', `Why: ${c.why}.`, '',
    `Before: ${b.measuredAt} · after: ${a.measuredAt} · build time: see evidence/schema/migrate_up_*.txt`, '',
    '## Query time (server time, median of warm runs; cold = first run)', '',
    '| query | set (args) | before ms | after ms | speed-up | rows examined before → after | cold before → after |',
    '|---|---|---|---|---|---|---|'];
  for (const x of a.queries) {
    const y = b.queries.find((z) => z.query === x.query && z.set === x.set);
    const up = y && x.medianMs > 0 ? `${(y.medianMs / x.medianMs).toFixed(1)}×` : '';
    lines.push(`| ${x.query} | ${x.set} ${JSON.stringify(x.args)} | ${y?.medianMs} | ${x.medianMs} | ${up} | ${y?.rowsExamined} → ${x.rowsExamined} | ${y?.coldMs} → ${x.coldMs} |`);
  }
  lines.push('', `## Write cost (${WRITE_N} ops each, one transaction on the demo store, rolled back)`, '',
    '| write | before median ms | after median ms | before p95 | after p95 |', '|---|---|---|---|---|');
  for (const w of a.writes) {
    const v = b.writes.find((z) => z.op === w.op);
    lines.push(`| ${w.op} | ${v?.medianMs} | ${w.medianMs} | ${v?.p95Ms} | ${w.p95Ms} |`);
  }
  const newBytes = a.storage.perIndex?.[c.index];
  lines.push('', '## Storage', '', `| | before | after |`, '|---|---|---|',
    `| ${c.table} index_length (MB) | ${mb(b.storage.indexBytes)} | ${mb(a.storage.indexBytes)} |`,
    `| ${c.drop ? 'change' : c.index} (MB) | — | ${newBytes ? mb(newBytes) + ' (innodb_index_stats)' : mb(a.storage.indexBytes - b.storage.indexBytes) + ' (index_length after − before)'} |`,
    `| ${c.table} data_length (MB) | ${mb(b.storage.dataBytes)} | ${mb(a.storage.dataBytes)} |`, '',
    `Plans: explain_before_*.txt / explain_after_*.txt`, '');
  return lines.join('\n');
}

function writeOverall() {
  const rows = [];
  for (const c of CANDIDATES) {
    const d = path.join(EVIDENCE_DIR, 't02', c.key);
    if (!fs.existsSync(path.join(d, 'after.json'))) continue;
    const b = JSON.parse(fs.readFileSync(path.join(d, 'before.json'), 'utf8'));
    const a = JSON.parse(fs.readFileSync(path.join(d, 'after.json'), 'utf8'));
    for (const x of a.queries) {
      const y = b.queries.find((z) => z.query === x.query && z.set === x.set);
      rows.push(`| ${c.index} | ${x.query} #${x.set} | ${y.medianMs} | ${x.medianMs} | ${(y.medianMs / Math.max(x.medianMs, 0.001)).toFixed(1)}× | ${y.rowsExamined} → ${x.rowsExamined} | ${a.storage.perIndex?.[c.index] ? mb(a.storage.perIndex[c.index]) : mb(a.storage.indexBytes - b.storage.indexBytes)} |`);
    }
    for (const w of a.writes) {
      const v = b.writes.find((z) => z.op === w.op);
      rows.push(`| ${c.index} | write ${w.op} | ${v.medianMs} | ${w.medianMs} | | | |`);
    }
  }
  fs.writeFileSync(path.join(ensureDir(path.join(EVIDENCE_DIR, 't02')), 'summary.md'),
    '# T02 — indexes, before/after (generated by db/t02/bench.js)\n\n' +
    'Server time in ms (median of warm runs). Per index details: evidence/t02/<key>/summary.md.\n\n' +
    '| index | query / write | before ms | after ms | speed-up | rows examined | index MB |\n|---|---|---|---|---|---|---|\n' +
    rows.join('\n') + '\n');
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
