import client from 'prom-client';

// Dedicated registry so tests can create several apps without "metric already registered" errors.
export const registry = new client.Registry();
registry.setDefaultLabels({ service: 'souqly-api' });
client.collectDefaultMetrics({ register: registry });

/** Per-request latency, labelled by route pattern (not raw URL, to keep cardinality bounded). */
export const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency by route, method and status',
  labelNames: ['route', 'method', 'status_code'] as const,
  // Buckets around the course targets: 1 s (store pages, checkout) and 2 s (search, dashboards).
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30],
  registers: [registry],
});

/** Statements stopped by the MAX_EXECUTION_TIME hint (MySQL error 3024). */
export const dbQueryTimeouts = new client.Counter({
  name: 'db_query_timeouts_total',
  help: 'Statements stopped by MAX_EXECUTION_TIME (ER_QUERY_TIMEOUT 3024)',
  labelNames: ['route'] as const,
  registers: [registry],
});

/** X3: Elasticsearch call latency by operation (search_store, search_marketplace, upsert, log). */
export const esDuration = new client.Histogram({
  name: 'search_es_duration_seconds',
  help: 'Elasticsearch call latency by operation',
  labelNames: ['op'] as const,
  buckets: [0.002, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
  registers: [registry],
});

/** X3: searches by the engine that answered (es, mysql, mysql-fallback) and the reason for a fallback. */
export const searchRequests = new client.Counter({
  name: 'search_requests_total',
  help: 'Searches by scope, engine that answered and fallback reason',
  labelNames: ['scope', 'engine', 'reason'] as const,
  registers: [registry],
});

/** X3: write-through of merchant product changes to Elasticsearch. */
export const searchEsWrites = new client.Counter({
  name: 'search_es_writes_total',
  help: 'Write-through of product changes to Elasticsearch by outcome',
  labelNames: ['outcome'] as const,
  registers: [registry],
});
