import type { Request } from 'express';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { config } from '../../config.js';
import { ah } from '../../lib/asyncHandler.js';
import { logLoginFailure } from '../../lib/security-log.js';
import { authenticate, userOf } from '../../middleware/auth.js';
import { AdminLoginBody, LoginBody, RegisterBody } from './auth.schemas.js';
import * as service from './auth.service.js';

function bodyEmail(req: Request): string {
  const e = (req.body as { email?: unknown } | undefined)?.email;
  return typeof e === 'string' ? e.trim().toLowerCase().slice(0, 190) : '';
}

/** Per (IP, email): slows password guessing on one account without locking the whole IP out. */
function authLimiter() {
  return rateLimit({
    windowMs: config.LOGIN_RATE_LIMIT_WINDOW_MS,
    limit: config.LOGIN_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? 'unknown')}|${bodyEmail(req)}`,
    handler: (req, res) => {
      req.log.warn({ event: 'auth_rate_limited', ip: req.ip, path: req.path }, 'auth_rate_limited');
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later', requestId: req.id },
      });
    },
  });
}

export function authRouter(): Router {
  const r = Router();
  const limiter = authLimiter();

  r.post(
    '/login',
    limiter,
    ah(async (req, res) => {
      const input = LoginBody.parse(req.body);
      const result = await service.login(input, (reason) =>
        logLoginFailure(req, { storeSlug: input.storeSlug, email: input.email, reason }),
      );
      res.json(result);
    }),
  );

  r.post(
    '/admin/login',
    limiter,
    ah(async (req, res) => {
      const input = AdminLoginBody.parse(req.body);
      const result = await service.adminLogin(input, (reason) =>
        logLoginFailure(req, { storeSlug: null, email: input.email, reason }),
      );
      res.json(result);
    }),
  );

  r.post(
    '/register',
    limiter,
    ah(async (req, res) => {
      const input = RegisterBody.parse(req.body);
      res.status(201).json(await service.register(input, req.log));
    }),
  );

  r.get(
    '/me',
    authenticate,
    ah(async (req, res) => {
      res.json(await service.me(userOf(req)));
    }),
  );

  return r;
}
