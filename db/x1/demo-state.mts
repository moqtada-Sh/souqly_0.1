// X1: keep the demo store's snapshot across a live move (the driver and the mover run in other processes).
//   (from backend/) SHARDING_ENABLED=true npx tsx ../db/x1/demo-state.mts save  <file.json>   snapshot of store 201
//   (from backend/) SHARDING_ENABLED=true npx tsx ../db/x1/demo-state.mts restore <file.json>  restoreDemo + assertGapFree
//   (from backend/) SHARDING_ENABLED=true npx tsx ../db/x1/demo-state.mts check                 assertGapFree only
// Both act on the shard that serves store 201 (the directory decides; restore refuses unless the fence there is
// 'active'), so after a move the restore cleans the new shard. The frozen source copy is never touched (no deletion
// on shard 0 before submission).
import fs from 'node:fs';

const B = '../../backend';
const { snapshotDemo, restoreDemo, assertGapFree, demoCounts } = await import(`${B}/scripts/lib/demo-writes.js`);
const { closePool } = await import(`${B}/src/db/pool.js`);

const [cmd, file] = process.argv.slice(2);
try {
  if (cmd === 'save' && file) {
    const s = await snapshotDemo();
    const json = { ...s, stock: [...s.stock], products: [...s.products] };
    fs.writeFileSync(file, JSON.stringify(json, null, 1));
    console.log(`saved: maxOrderId ${s.maxOrderId}, maxEventId ${s.maxEventId}, nextSeq ${s.nextSeq}, products ${s.stock.size}`);
  } else if (cmd === 'restore' && file) {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const s = { ...j, stock: new Map(j.stock), products: new Map(j.products) };
    console.log('rows since the snapshot, before restore:', JSON.stringify(await demoCounts(s)));
    await restoreDemo(s);
    console.log('after restore:', JSON.stringify(await demoCounts(s)), '· assertGapFree passed');
  } else if (cmd === 'check') {
    await assertGapFree();
    console.log('assertGapFree passed');
  } else {
    console.error('usage: demo-state.mts save|restore <file.json> | check');
    process.exitCode = 2;
  }
} finally {
  await closePool();
}
