import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, '..'),
  outputFileTracingIncludes: {
    '/api/\\[\\[\\.\\.\\.route\\]\\]': [
      '../api/_dist/**/*',
      '../api/node_modules/**/*',
      '../db/migrations/**/*',
      '../docs/openapi.yaml',
    ],
  },
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'pino', 'jsonwebtoken'],
};

export default nextConfig;
