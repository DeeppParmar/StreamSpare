import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Errors } from '../utils/errors.js';

export type Role =
  | 'viewer'
  | 'content_editor'
  | 'media_ops_engineer'
  | 'subscription_support'
  | 'administrator';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      requestId: string;
    }
  }
}

export function signAccessToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      tv: user.tokenVersion,
    },
    env.jwtSecret,
    { expiresIn: 900 }
  );
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(Errors.unauthorized('Authentication required'));
    return;
  }
  const token = header.slice(7).trim();
  try {
    const payload = jwt.verify(token, env.jwtSecret) as {
      sub: string;
      email: string;
      fullName: string;
      role: Role;
      tv: number;
    };
    req.user = {
      id: payload.sub,
      email: payload.email,
      fullName: payload.fullName,
      role: payload.role,
      tokenVersion: payload.tv,
    };
    next();
  } catch {
    next(Errors.unauthorized('Invalid or expired session token'));
  }
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = header.slice(7).trim();
  try {
    const payload = jwt.verify(token, env.jwtSecret) as {
      sub: string;
      email: string;
      fullName: string;
      role: Role;
      tv: number;
    };
    req.user = {
      id: payload.sub,
      email: payload.email,
      fullName: payload.fullName,
      role: payload.role,
      tokenVersion: payload.tv,
    };
  } catch {}
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(Errors.unauthorized('Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(Errors.forbidden(`Role ${req.user.role} is not permitted for this action`));
      return;
    }
    next();
  };
}
