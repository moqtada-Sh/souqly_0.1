import pino from 'pino';
import { config } from '../config.js';

// One logger for the process. Request-scoped children carry `requestId` (middleware/requestContext.ts).
// Output goes through a multistream so tools can attach extra sinks at runtime: the isolation proof
// and the tests capture security events this way (see addLogSink).
const sinks = pino.multistream([]);

if (config.LOG_STDOUT) {
  if (config.NODE_ENV === 'development') {
    // pino-pretty is a dev dependency: load it only in development.
    const { default: pretty } = await import('pino-pretty');
    sinks.add({ level: 'trace', stream: pretty({ translateTime: 'SYS:HH:MM:ss.l', singleLine: true }) });
  } else {
    sinks.add({ level: 'trace', stream: pino.destination(1) });
  }
}

export const logger = pino(
  {
    level: config.LOG_LEVEL,
    base: { service: 'souqly-api' },
    redact: {
      paths: [
        'password',
        '*.password',
        'password_hash',
        '*.password_hash',
        'passwordHash',
        '*.passwordHash',
        'token',
        '*.token',
        'authorization',
        '*.authorization',
        'headers.authorization',
        'headers.cookie',
      ],
      censor: '[redacted]',
    },
  },
  sinks,
);

export type Logger = typeof logger;

/** Attach an extra destination (e.g. an evidence file or an in-memory capture). */
export function addLogSink(stream: NodeJS.WritableStream, level: pino.Level = 'warn'): void {
  sinks.add({ level, stream });
}
