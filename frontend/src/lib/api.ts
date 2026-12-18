// The one fetch wrapper: base /api, JSON, Authorization from the auth store, the API's error shape → ApiError,
// timings for the HUD, and an AbortSignal timeout on every call.
import { authStore } from '@/stores/auth';
import { parseResponseTime, parseServerTiming, timings } from './timing';

export interface ApiErrorDetail {
  path?: string;
  message?: string;
  [k: string]: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;
  readonly retryAfter?: number;
  constructor(init: { status: number; code: string; message: string; requestId?: string; details?: unknown; retryAfter?: number }) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId;
    this.details = init.details;
    this.retryAfter = init.retryAfter;
  }
  /** Network failure, client timeout, or a 5xx the server marked as retryable. */
  get transient() {
    return this.status === 0 || this.code === 'TX_CONFLICT' || this.code === 'QUERY_TIMEOUT' || this.code === 'DB_UNAVAILABLE';
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Client-side limit; the server's own query limit is 120 s. */
  timeoutMs?: number;
}

export interface RawResponse<T> {
  data: T;
  status: number;
  headers: Headers;
}

const DEFAULT_TIMEOUT = 30_000;
const TOKEN_CODES = new Set(['TOKEN_EXPIRED', 'TOKEN_INVALID', 'TOKEN_MISSING']);

export function buildUrl(path: string, query?: RequestOptions['query']): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return `/api${path}${s ? `?${s}` : ''}`;
}

/** Parse any error body into ApiError (the API always sends { error: { code, message, requestId, details } }). */
export async function toApiError(res: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON (proxy error page, empty body) */
  }
  const e = (body as { error?: { code?: string; message?: string; requestId?: string; details?: unknown } } | null)?.error;
  const ra = Number(res.headers.get('Retry-After'));
  return new ApiError({
    status: res.status,
    code: e?.code ?? (res.status >= 500 ? 'INTERNAL' : `HTTP_${res.status}`),
    message: e?.message ?? res.statusText ?? 'Request failed',
    requestId: e?.requestId ?? res.headers.get('X-Request-Id') ?? undefined,
    details: e?.details,
    retryAfter: Number.isFinite(ra) && ra > 0 ? ra : undefined,
  });
}

export async function apiRaw<T>(path: string, opts: RequestOptions = {}): Promise<RawResponse<T>> {
  const method = opts.method ?? 'GET';
  const url = buildUrl(path, opts.query);
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = authStore.token();
  if (token) headers.Authorization = `Bearer ${token}`;

  const timeout = AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const t0 = performance.now();
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal });
  } catch (err) {
    if (opts.signal?.aborted) throw err; // the caller cancelled (TanStack Query): not an error to show
    const timedOut = timeout.aborted;
    timings.push({ method, path, status: 0, clientMs: performance.now() - t0 });
    throw new ApiError({
      status: 0,
      code: timedOut ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR',
      message: timedOut ? 'The request took too long' : 'Network error',
    });
  }
  timings.push({
    method,
    path: url.replace(/^\/api/, ''), // with the query string, as the HUD shows it
    status: res.status,
    clientMs: performance.now() - t0,
    requestId: res.headers.get('X-Request-Id') ?? undefined,
    ...parseServerTiming(res.headers.get('Server-Timing')),
    total: parseServerTiming(res.headers.get('Server-Timing')).total ?? parseResponseTime(res.headers.get('X-Response-Time')),
  });

  if (!res.ok) {
    const err = await toApiError(res);
    if (res.status === 401 && token && TOKEN_CODES.has(err.code)) {
      authStore.expire(err.code === 'TOKEN_EXPIRED' ? 'expired' : 'invalid');
    }
    throw err;
  }
  const data = (res.status === 204 ? null : await res.json()) as T;
  return { data, status: res.status, headers: res.headers };
}

export async function api<T>(path: string, opts?: RequestOptions): Promise<T> {
  return (await apiRaw<T>(path, opts)).data;
}
