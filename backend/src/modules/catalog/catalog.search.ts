// X3: which engine answers a search. SEARCH_ENGINE=mysql (default): the T01 LIKE statements, as measured in T01/T02.
// SEARCH_ENGINE=es: Elasticsearch ranks (src/search/es.ts) and MySQL returns the rows; on a timeout, an error or an
// open circuit breaker the same T01 LIKE statement answers instead ("mysql-fallback"), so search never fails
// because of Elasticsearch. Every search is counted (search_requests_total) and, when Elasticsearch is configured,
// logged to search-logs-* for Kibana.
import type { Logger } from 'pino';
import { config } from '../../config.js';
import { searchRequests } from '../../lib/metrics.js';
import type { StoreId } from '../../lib/tenant.js';
import * as es from '../../search/es.js';
import * as repo from './catalog.repo.js';

export type Engine = 'es' | 'mysql' | 'mysql-fallback';
export interface SearchResult {
  rows: repo.SearchHitRow[];
  engine: Engine;
  esMs: number | null;
}

/** null = try Elasticsearch; otherwise the reason not to. */
function skipReason(): string | null {
  if (config.SEARCH_ENGINE !== 'es') return 'engine_mysql';
  if (!config.ES_PASSWORD) return 'not_configured';
  if (!es.esAvailable()) return 'breaker_open';
  return null;
}

async function run(
  scope: 'store' | 'marketplace',
  storeId: StoreId | null,
  term: string,
  viaEs: () => Promise<{ rows: repo.SearchHitRow[]; esMs: number }>,
  viaMysql: () => Promise<repo.SearchHitRow[]>,
  log: Logger,
): Promise<SearchResult> {
  const t0 = performance.now();
  let reason = skipReason();
  let result: SearchResult | undefined;
  if (reason === null) {
    try {
      const r = await viaEs();
      result = { rows: r.rows, engine: 'es', esMs: r.esMs };
    } catch (err) {
      reason = err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'error';
      log.warn({ event: 'search_fallback', scope, reason, err: String(err) }, 'search fell back to MySQL');
    }
  }
  if (!result) {
    const engine: Engine = config.SEARCH_ENGINE === 'es' ? 'mysql-fallback' : 'mysql';
    result = { rows: await viaMysql(), engine, esMs: null };
  }
  searchRequests.inc({ scope, engine: result.engine, reason: result.engine === 'es' ? 'none' : (reason ?? 'none') });
  es.logSearch({
    scope,
    store_id: storeId,
    q: term,
    engine: result.engine,
    results: result.rows.length,
    ms: Math.round((performance.now() - t0) * 10) / 10,
    es_ms: result.esMs === null ? null : Math.round(result.esMs * 10) / 10,
    fallback_reason: result.engine === 'mysql-fallback' ? reason : null,
  });
  return result;
}

export function searchInStore(storeId: StoreId, term: string, log: Logger): Promise<SearchResult> {
  return run(
    'store',
    storeId,
    term,
    async () => {
      const { ids, ms } = await es.searchStoreIds(storeId, term);
      return { rows: await repo.hydrateInStore(storeId, ids), esMs: ms };
    },
    () => repo.searchInStore(storeId, term),
    log,
  );
}

export function searchMarketplace(term: string, log: Logger): Promise<SearchResult> {
  return run(
    'marketplace',
    null,
    term,
    async () => {
      const { ids, ms } = await es.searchMarketplaceIds(term);
      return { rows: await repo.hydrateMarketplace(ids), esMs: ms };
    },
    () => repo.searchMarketplace(term),
    log,
  );
}
