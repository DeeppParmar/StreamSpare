import cookieParser from 'cookie-parser';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { dbPool, ensureDbInitialized } from './db/pool.js';
import { errorHandler, requestContext } from './middleware/requestContext.js';
import { adminRouter } from './modules/admin.routes.js';
import { authRouter } from './modules/auth.routes.js';
import { catalogRouter } from './modules/catalog.routes.js';
import { opsRouter } from './modules/ops.routes.js';
import { playbackRouter } from './modules/playback.routes.js';
import { subscriptionsRouter } from './modules/subscriptions.routes.js';

export const app = express();
app.disable('x-powered-by');
app.disable('etag');
app.set('trust proxy', 1);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(requestContext);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (origin === env.corsOrigin || origin.startsWith('http://localhost:'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key, X-Request-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const authLimiter = rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false });
app.use('/api/v1/auth/login', authLimiter);

app.get(['/health', '/api/health'], (_req, res) => {
  res.json({ status: 'ok', service: 'streamsphere-api' });
});

app.get(['/ready', '/api/ready'], async (_req, res) => {
  try {
    await ensureDbInitialized();
    await dbPool.query('SELECT 1');
    res.json({ status: 'ready', db: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'not_ready', error: String(err) });
  }
});

app.use('/api/v1', authRouter);
app.use('/api/v1', catalogRouter);
app.use('/api/v1', playbackRouter);
app.use('/api/v1', subscriptionsRouter);
app.use('/api/v1', opsRouter);
app.use('/api/v1', adminRouter);

app.use(errorHandler);
