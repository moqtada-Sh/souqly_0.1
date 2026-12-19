// X3: the API's Elasticsearch client (plain fetch, no extra dependency), as the least-privilege user souqly_api.
//
// Elasticsearch only RANKS: it returns product ids. The rows the shopper sees always come from MySQL afterwards
// (store_id = ? kept, current price and stock), so a stale index can never show a wrong price or another store's
// product. Every call has a timeout (ES_TIMEOUT_MS); after 3 failures in a row a circuit breaker skips Elasticsearch
// for 30 s, so a dead cluster costs nothing but the fallback to the T01 LIKE statements.
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { esDuration, searchEsWrites } from '../lib/metrics.js';
import type { StoreId } from '../lib/tenant.js';

const ALIAS = 'products';
const SIZE = 24;
const BREAKER_FAILURES = 3;
const BREAKER_OPEN_MS = 30_000;

let failures = 0;
let openUntil = 0;

/** Elasticsearch is configured and the breaker is closed. */
export function esAvailable(now = Date.now()): boolean {
  return Boolean(config.ES_PASSWORD) && now >= openUntil;
}

/** Test hook: close the breaker. */
export function resetBreaker(): void {
  failures = 0;
  openUntil = 0;
}

function auth(): string {
  return 'Basic ' + Buffer.from(`${config.ES_USER}:${config.ES_PASSWORD ?? ''}`).toString('base64');
}

// Only the searches move the breaker: a successful log write right after a failed search must not reset it.
const BREAKER_OPS = new Set(['search_store', 'search_marketplace']);

async function call<T>(op: string, method: string, path: string, body: unknown): Promise<{ data: T; ms: number }> {
  const t0 = performance.now();
  try {
    const res = await fetch(config.ES_URL + path, {
      method,
      headers: { Authorization: auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.ES_TIMEOUT_MS),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`ES ${op} ${res.status}: ${text.slice(0, 200)}`);
    if (BREAKER_OPS.has(op)) failures = 0;
    const ms = performance.now() - t0;
    esDuration.observe({ op }, ms / 1000);
    return { data: JSON.parse(text) as T, ms };
  } catch (err) {
    if (BREAKER_OPS.has(op)) {
      failures += 1;
      if (failures >= BREAKER_FAILURES) openUntil = Date.now() + BREAKER_OPEN_MS;
    }
    throw err;
  }
}

interface SearchResponse {
  took: number;
  hits: { hits: { _id: string }[] };
}

function query(term: string, filter: object[]) {
  return {
    size: SIZE,
    track_total_hits: false,
    _source: false,
    query: {
      bool: {
        filter: [{ term: { is_active: true } }, ...filter],
        must: [{ multi_match: { query: term, fields: ['title^3', 'title.prefix'], fuzziness: 'AUTO', operator: 'and' } }],
      },
    },
  };
}

export interface EsIds {
  ids: number[];
  ms: number;
}

/**
 * Search inside ONE store. The store id is required by the type (StoreId comes from the authenticated token or the
 * resolved slug, never from the request body) and always becomes a `term` filter: there is no way to call this
 * without one.
 */
export async function searchStoreIds(storeId: StoreId, term: string): Promise<EsIds> {
  const { data, ms } = await call<SearchResponse>('search_store', 'POST', `/${ALIAS}/_search`, query(term, [{ term: { store_id: storeId } }]));
  return { ids: data.hits.hits.map((h) => Number(h._id)), ms };
}

/** Marketplace search: all stores on purpose (public catalog, active products only), like SEARCH_MARKETPLACE. */
export async function searchMarketplaceIds(term: string): Promise<EsIds> {
  const { data, ms } = await call<SearchResponse>('search_marketplace', 'POST', `/${ALIAS}/_search`, query(term, []));
  return { ids: data.hits.hits.map((h) => Number(h._id)), ms };
}

export interface ProductDoc {
  id: number;
  tenant_id: number;
  store_id: number;
  sku: string;
  title: string;
  category: string;
  price: number;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

/**
 * Write-through after a merchant change was COMMITTED. Never throws and never delays the merchant's answer beyond
 * the timeout: a failure is logged and counted, and the sync job (db/x3/sync.mts incremental, products.updated_at)
 * repairs it within a minute.
 */
export async function upsertProduct(doc: ProductDoc): Promise<void> {
  if (!config.ES_PASSWORD) return;
  try {
    await call('upsert', 'PUT', `/${ALIAS}/_doc/${doc.id}`, doc);
    searchEsWrites.inc({ outcome: 'ok' });
  } catch (err) {
    searchEsWrites.inc({ outcome: 'failed' });
    logger.warn({ event: 'es_write_through_failed', productId: doc.id, storeId: doc.store_id, err: String(err) }, 'es write-through failed');
  }
}

export interface SearchLog {
  scope: 'store' | 'marketplace';
  store_id: number | null;
  q: string;
  engine: 'es' | 'mysql' | 'mysql-fallback';
  results: number;
  ms: number;
  es_ms: number | null;
  fallback_reason: string | null;
}

/** One document per search in search-logs-YYYY.MM.DD (Kibana's search analytics). Fire and forget. */
export function logSearch(entry: SearchLog): void {
  if (!config.ES_PASSWORD || !esAvailable()) return;
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  call('log', 'POST', `/search-logs-${day}/_doc`, { '@timestamp': new Date().toISOString(), ...entry }).catch(() => {
    // analytics only: a lost log line never reaches the shopper
  });
}
