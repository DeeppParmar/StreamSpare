const isVercel = process.env.VERCEL === '1' || process.env.VERCEL === 'true';
const vercelUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '';

export const env = {
  isVercel,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  appEnv: process.env.APP_ENV ?? (isVercel ? 'production' : 'development'),
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: (process.env.DATABASE_URL ?? '').trim(),
  jwtSecret: process.env.JWT_SECRET ?? 'streamsphere-dev-jwt-secret-change-me-in-prod-2026',
  playbackSigningSecret: process.env.PLAYBACK_SIGNING_SECRET ?? 'streamsphere-dev-playback-signing-secret-2026',
  serviceToken: process.env.SERVICE_TOKEN ?? 'streamsphere-dev-service-token-2026',
  corsOrigin: process.env.CORS_ORIGIN ?? (vercelUrl || 'http://localhost:3000'),
  pyMediaUrl: process.env.PY_MEDIA_URL ?? (vercelUrl ? `${vercelUrl}/api/py` : 'http://127.0.0.1:8000'),
  accessTokenTtl: '15m',
  refreshTokenDays: 7,
  playbackTokenTtlSeconds: 120,
};
