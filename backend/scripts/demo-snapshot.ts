// Snapshot and restore of the demo store (201) around a write run that is driven from outside the backend
// (the merchant write suite in Playwright). Wraps scripts/lib/demo-writes.ts: restoreDemo() removes the rows
// created after the snapshot in store 201 and puts stock, price, title, category, is_active and the order
// sequence back, then checks the numbering is gap-free. Orders that existed at snapshot time are kept.
//   npx tsx scripts/demo-snapshot.ts save <file.json>
//   npx tsx scripts/demo-snapshot.ts restore <file.json>
import { readFileSync, writeFileSync } from 'node:fs';

process.env.LOG_STDOUT = 'false';
const { closePool } = await import('../src/db/pool.js');
const { restoreDemo, snapshotDemo } = await import('./lib/demo-writes.js');
type Snap = Awaited<ReturnType<typeof snapshotDemo>>;

const [cmd, file] = process.argv.slice(2);
if (!file || (cmd !== 'save' && cmd !== 'restore')) {
  console.error('usage: demo-snapshot.ts save|restore <file.json>');
  process.exit(2);
}
try {
  if (cmd === 'save') {
    const s = await snapshotDemo();
    writeFileSync(file, JSON.stringify({ ...s, stock: [...s.stock], products: [...s.products] }, null, 2));
    process.stdout.write(`${JSON.stringify({ saved: file, maxOrderId: s.maxOrderId, maxProductId: s.maxProductId, nextSeq: s.nextSeq })}\n`);
  } else {
    const j = JSON.parse(readFileSync(file, 'utf8')) as Omit<Snap, 'stock' | 'products'> & {
      stock: [number, number][];
      products: [number, Snap['products'] extends Map<number, infer V> ? V : never][];
    };
    await restoreDemo({ ...j, stock: new Map(j.stock), products: new Map(j.products) });
    process.stdout.write(`${JSON.stringify({ restored: file })}\n`);
  }
} finally {
  await closePool();
}
