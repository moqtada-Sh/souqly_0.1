import compression from 'compression';
import cors from 'cors';
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { requestContext } from './middleware/requestContext.js';
import { dbClockScope, timing } from './middleware/timing.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { checkoutRouter } from './modules/checkout/checkout.routes.js';
import { merchantRouter } from './modules/merchant/merchant.routes.js';
import { opsRouter } from './modules/ops/ops.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { eventsRouter } from './modules/events/events.routes.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use(requestContext);
  app.use(timing);
  // gzip for bodies over 1 KB (JSON lists such as /api/stores). Registered after timing: compression wraps
  // writeHead on top of timing's wrapper, so Server-Timing / X-Response-Time are still set just before the
  // headers go out, and they are measured the same way (handler time, not transfer time).
  app.use(compression({ threshold: 1024 }));
  app.use(helmet());
  app.use(
    cors({
      origin: config.CORS_ORIGIN,
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id'],
      exposedHeaders: [
        'X-Request-Id',
        'Retry-After',
        'Server-Timing',
        'X-Response-Time',
        'Idempotent-Replayed',
        'X-Search-Engine',
      ],
    }),
  );
  // Lets the frontend's origin read Server-Timing through the Resource Timing API too.
  app.use((_req, res, next) => {
    res.setHeader('Timing-Allow-Origin', config.CORS_ORIGIN.join(', '));
    next();
  });
  app.use(express.json({ limit: '100kb' }));
  app.use(dbClockScope);

  // Ops endpoints live at the root (Prometheus / uptime checkers expect /metrics and /health).
  app.use(opsRouter);

  const api = Router();
  api.use(
    rateLimit({
      windowMs: config.RATE_LIMIT_WINDOW_MS,
      limit: config.RATE_LIMIT_MAX,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (req, res) => {
        res
          .status(429)
          .json({ error: { code: 'RATE_LIMITED', message: 'Too many requests', requestId: req.id } });
      },
    }),
  );
  // Domain routers.
  api.use('/auth', authRouter());
  api.use(catalogRouter());
  api.use('/cart', cartRouter());
  api.use('/checkout', checkoutRouter());
  api.use('/merchant', merchantRouter());
  api.use('/admin', adminRouter());
  api.use('/me', ordersRouter());
  api.use('/events', eventsRouter());
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
