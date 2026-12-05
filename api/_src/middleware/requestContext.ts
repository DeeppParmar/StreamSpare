import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import pino from 'pino';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: ['req.headers.authorization', 'req.headers.cookie', 'password', 'passwordHash'],
});

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const rid = (req.headers['x-request-id'] as string | undefined) || crypto.randomUUID();
  req.requestId = rid;
  res.setHeader('X-Request-Id', rid);
  next();
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.requestId ?? 'unknown';
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        requestId,
        ...(err.details ?? {}),
      },
    });
    return;
  }
  if (err instanceof ZodError) {
    const msg = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: msg, requestId },
    });
    return;
  }
  const pgErr = err as { code?: string; message?: string };
  if (pgErr?.code === '23505') {
    res.status(409).json({
      error: { code: 'CONFLICT', message: 'A record with this unique key already exists', requestId },
    });
    return;
  }
  logger.error({ err: pgErr?.message ?? String(err), requestId }, 'Unhandled error');
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred', requestId },
  });
}
