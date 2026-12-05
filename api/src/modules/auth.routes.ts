import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { withTx } from '../db/pool.js';
import { env } from '../config/env.js';
import { hashPassword, sha256Hex, verifyPassword } from '../utils/crypto.js';
import { Errors } from '../utils/errors.js';
import { requireAuth, signAccessToken, type Role } from '../security/auth.js';
import { writeAuditLog } from '../security/audit.js';

export const authRouter = Router();

function setRefreshCookie(res: import('express').Response, token: string): void {
  res.cookie('ss_refresh', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: env.refreshTokenDays * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  });
}

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const body = z.object({
      email: z.string().email(),
      password: z.string().min(6),
    }).parse(req.body);

    const out = await withTx(async (client) => {
      const uRes = await client.query<{
        id: string;
        email: string;
        full_name: string;
        password_hash: string;
        role: Role;
        status: string;
        failed_login_attempts: number;
        locked_until: string | null;
        token_version: number;
      }>(
        `SELECT id, email, full_name, password_hash, role, status, failed_login_attempts, locked_until::text, token_version
         FROM users WHERE lower(email) = lower($1)`,
        [body.email]
      );
      if (uRes.rowCount === 0) throw Errors.unauthorized('Invalid email or password');
      const u = uRes.rows[0];
      if (u.status !== 'ACTIVE') throw Errors.forbidden('Account is disabled');
      if (u.locked_until && new Date(u.locked_until) > new Date()) {
        throw Errors.tooMany('Account temporarily locked due to repeated failed logins');
      }

      const ok = await verifyPassword(u.password_hash, body.password);
      if (!ok) {
        const nextFails = u.failed_login_attempts + 1;
        await client.query(
          `UPDATE users
           SET failed_login_attempts = $1,
               locked_until = CASE WHEN $1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END
           WHERE id = $2`,
          [nextFails, u.id]
        );
        throw Errors.unauthorized('Invalid email or password');
      }

      await client.query(`UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1`, [u.id]);

      const rawRefresh = crypto.randomBytes(32).toString('hex');
      const familyId = crypto.randomUUID();
      await client.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
         VALUES ($1, $2, $3, now() + interval '${env.refreshTokenDays} days')`,
        [u.id, sha256Hex(rawRefresh), familyId]
      );

      const user = { id: u.id, email: u.email, fullName: u.full_name, role: u.role, tokenVersion: u.token_version };
      const accessToken = signAccessToken(user);

      await writeAuditLog(client, {
        actorId: u.id,
        actorRole: u.role,
        action: 'AUTH_LOGIN',
        entityType: 'user',
        entityId: u.id,
        requestId: req.requestId,
      });

      return { user, accessToken, rawRefresh };
    });

    setRefreshCookie(res, out.rawRefresh);
    res.json({ accessToken: out.accessToken, user: out.user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/register', async (req, res, next) => {
  try {
    const body = z.object({
      email: z.string().email(),
      fullName: z.string().min(2).max(100),
      password: z.string().min(8),
    }).parse(req.body);

    const pwHash = await hashPassword(body.password);
    const out = await withTx(async (client) => {
      const exists = await client.query(`SELECT id FROM users WHERE lower(email) = lower($1)`, [body.email]);
      if ((exists.rowCount ?? 0) > 0) throw Errors.conflict('An account with this email already exists');

      const u = (await client.query<{ id: string; email: string; full_name: string; role: Role; token_version: number }>(
        `INSERT INTO users (email, full_name, password_hash, role)
         VALUES ($1, $2, $3, 'viewer')
         RETURNING id, email, full_name, role, token_version`,
        [body.email.toLowerCase(), body.fullName, pwHash]
      )).rows[0];

      const rawRefresh = crypto.randomBytes(32).toString('hex');
      const familyId = crypto.randomUUID();
      await client.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
         VALUES ($1, $2, $3, now() + interval '${env.refreshTokenDays} days')`,
        [u.id, sha256Hex(rawRefresh), familyId]
      );

      const user = { id: u.id, email: u.email, fullName: u.full_name, role: u.role, tokenVersion: u.token_version };
      return { user, accessToken: signAccessToken(user), rawRefresh };
    });

    setRefreshCookie(res, out.rawRefresh);
    res.status(201).json({ accessToken: out.accessToken, user: out.user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/refresh', async (req, res, next) => {
  try {
    const raw = (req.cookies?.ss_refresh as string | undefined) || '';
    if (!raw) throw Errors.unauthorized('Refresh token missing');

    const out = await withTx(async (client) => {
      const tokenHash = sha256Hex(raw);
      const tRes = await client.query<{
        id: string; user_id: string; family_id: string; revoked_at: string | null; expires_at: string;
      }>(
        `SELECT id, user_id, family_id, revoked_at::text, expires_at::text
         FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash]
      );
      if (tRes.rowCount === 0) throw Errors.unauthorized('Invalid refresh token');
      const row = tRes.rows[0];

      if (row.revoked_at) {
        // Reuse detection: revoke entire token family!
        await client.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL`, [row.family_id]);
        throw Errors.unauthorized('Refresh token reuse detected; session revoked');
      }
      if (new Date(row.expires_at) <= new Date()) {
        throw Errors.unauthorized('Refresh token expired');
      }

      const uRes = await client.query<{
        id: string; email: string; full_name: string; role: Role; status: string; token_version: number;
      }>(`SELECT id, email, full_name, role, status, token_version FROM users WHERE id = $1`, [row.user_id]);
      if (uRes.rowCount === 0 || uRes.rows[0].status !== 'ACTIVE') throw Errors.unauthorized('User inactive');
      const u = uRes.rows[0];

      const nextRaw = crypto.randomBytes(32).toString('hex');
      const nextIns = await client.query<{ id: string }>(
        `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
         VALUES ($1, $2, $3, now() + interval '${env.refreshTokenDays} days') RETURNING id`,
        [u.id, sha256Hex(nextRaw), row.family_id]
      );
      await client.query(`UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $1 WHERE id = $2`, [nextIns.rows[0].id, row.id]);

      const user = { id: u.id, email: u.email, fullName: u.full_name, role: u.role, tokenVersion: u.token_version };
      return { user, accessToken: signAccessToken(user), nextRaw };
    });

    setRefreshCookie(res, out.nextRaw);
    res.json({ accessToken: out.accessToken, user: out.user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/logout', async (req, res, next) => {
  try {
    const raw = (req.cookies?.ss_refresh as string | undefined) || '';
    if (raw) {
      await withTx(async (client) => {
        await client.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1`, [sha256Hex(raw)]);
      });
    }
    res.clearCookie('ss_refresh', { path: '/api/v1/auth' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const data = await withTx(async (client) => {
      const subRes = await client.query(
        `SELECT s.id, s.status, s.current_period_start::text, s.current_period_end::text, s.cancel_at_period_end,
                p.id AS plan_id, p.code AS plan_code, p.name AS plan_name, p.price_monthly::text,
                p.max_concurrent_devices, p.max_resolution, p.tier_rank
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
         WHERE s.user_id = $1
         ORDER BY s.created_at DESC LIMIT 1`,
        [user.id]
      );
      const entRes = await client.query(
        `SELECT id, entitlement_key, source, valid_until::text FROM entitlements
         WHERE user_id = $1 AND revoked_at IS NULL AND valid_until > now()`,
        [user.id]
      );
      const devRes = await client.query(
        `SELECT id, device_name, platform, last_seen_at::text, revoked_at::text
         FROM devices WHERE user_id = $1 ORDER BY last_seen_at DESC`,
        [user.id]
      );
      return {
        user,
        subscription: subRes.rows[0] ?? null,
        entitlements: entRes.rows,
        devices: devRes.rows,
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});
