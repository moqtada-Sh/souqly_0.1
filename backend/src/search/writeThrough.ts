// X3 write-through: after a merchant's product change has COMMITTED and the answer has gone out, re-read the row
// (store_id = ? from the token, T03) and upsert it into Elasticsearch. Fire and forget: the merchant never waits
// for or sees an Elasticsearch failure; db/x3/sync.mts incremental (products.updated_at) repairs a missed write.
// Stock changes do not come here: stock is not in the index (results read it live from MySQL).
import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../config.js';
import { poolForStore } from '../db/shards.js';
import { logger } from '../lib/logger.js';
import type { StoreId } from '../lib/tenant.js';
import { PRODUCT_FOR_INDEX } from '../sql/search.js';
import { upsertProduct } from './es.js';

/** 'YYYY-MM-DD hh:mm:ss' (UTC, the pool's dateStrings) or a Date -> ISO 8601 with Z. */
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v).replace(' ', 'T') + 'Z');

export async function reindexProduct(storeId: StoreId, productId: number): Promise<void> {
  if (!config.ES_PASSWORD) return;
  try {
    // the store's shard (X1; flag off: the primary pool as before)
    const [rows] = await (
      await poolForStore(storeId)
    ).query<RowDataPacket[]>(PRODUCT_FOR_INDEX, [storeId, productId]);
    const r = rows[0];
    if (!r) return;
    await upsertProduct({
      id: Number(r.id),
      tenant_id: Number(r.tenant_id),
      store_id: Number(r.store_id),
      sku: String(r.sku),
      title: String(r.title),
      category: String(r.category),
      price: Number(r.price),
      is_active: Number(r.is_active) === 1,
      created_at: iso(r.created_at),
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    logger.warn(
      { event: 'es_write_through_failed', productId, storeId, err: String(err) },
      'es write-through failed',
    );
  }
}

/** Run after the response is finished, so the merchant's latency is unchanged. */
export function reindexAfterResponse(
  res: { once(e: 'finish', f: () => void): unknown },
  storeId: StoreId,
  productId: number,
): void {
  if (!config.ES_PASSWORD) return;
  res.once('finish', () => void reindexProduct(storeId, productId));
}
