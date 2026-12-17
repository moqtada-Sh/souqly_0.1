import type { Logger } from '../lib/logger.js';
import type { AuthUser } from '../lib/jwt.js';
import type { TenantCtx } from '../lib/tenant.js';

declare global {
  // Express augments its Request type through this global namespace.

  namespace Express {
    interface Request {
      /** Request id: echoed in the X-Request-Id header, every log line and every error body. */
      id: string;
      /** Logger bound to this request (carries requestId). */
      log: Logger;
      /** Set by middleware/auth.ts from a verified token only. */
      user?: AuthUser;
      /** Set by middleware/tenant.ts from req.user only (never from path, query, body or headers). */
      tenant?: TenantCtx;
    }
  }
}

export {};
