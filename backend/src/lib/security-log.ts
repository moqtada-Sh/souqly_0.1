import { createHash } from 'node:crypto';
import type { Request } from 'express';
import client from 'prom-client';
import { routeLabel } from '../middleware/timing.js';
import { registry } from './metrics.js';

export const tenantViolations = new client.Counter({
  name: 'souqly_tenant_violation_attempts_total',
  help: 'Requests that tried to reach another tenant (or another customer) and were refused',
  labelNames: ['route', 'target'] as const,
  registers: [registry],
});

export const loginFailures = new client.Counter({
  name: 'souqly_login_failures_total',
  help: 'Failed logins by reason',
  labelNames: ['reason'] as const,
  registers: [registry],
});

export type ViolationReason = 'cross_store' | 'cross_customer' | 'param_tampering';

export interface Violation {
  reason: ViolationReason;
  targetType: 'product' | 'order' | 'store_param';
  targetId: number | string | null;
  /** Store that owns the target (null when unknown or not found). */
  targetStoreId: number | null;
  /** For param_tampering: which parameter, and the value that was ignored. */
  param?: string;
  suppliedValue?: string;
}

/** The "failed attempt" evidence: one warn line per refused cross-tenant access, plus a counter. */
export function logTenantViolation(req: Request, v: Violation): void {
  const route = routeLabel(req);
  tenantViolations.inc({ route, target: v.targetType });
  req.log.warn(
    {
      event: 'tenant_violation_attempt',
      reason: v.reason,
      userId: req.user?.id ?? null,
      role: req.user?.role ?? null,
      tokenStoreId: req.user?.storeId ?? null,
      targetType: v.targetType,
      targetId: v.targetId,
      targetStoreId: v.targetStoreId,
      ...(v.param ? { param: v.param, suppliedValue: v.suppliedValue } : {}),
      method: req.method,
      route,
      ip: req.ip,
    },
    'tenant_violation_attempt',
  );
}

/** sha256 of the lower-cased email, first 12 hex chars: lets us correlate attempts without logging emails. */
export function emailHash(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 12);
}

export function logLoginFailure(
  req: Request,
  f: { storeSlug: string | null; email: string; reason: 'unknown_store' | 'unknown_user' | 'bad_password' },
): void {
  loginFailures.inc({ reason: f.reason });
  req.log.warn(
    {
      event: 'auth_login_failed',
      storeSlug: f.storeSlug,
      emailHash: emailHash(f.email),
      reason: f.reason,
      ip: req.ip,
    },
    'auth_login_failed',
  );
}
