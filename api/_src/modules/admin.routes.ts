import { Router } from 'express';
import { z } from 'zod';
import { withTx } from '../db/pool.js';
import { hashPassword } from '../utils/crypto.js';
import { Errors } from '../utils/errors.js';
import { requireAuth, requireRole } from '../security/auth.js';
import { writeAuditLog } from '../security/audit.js';

export const adminRouter = Router();

adminRouter.get('/admin/users', requireAuth, requireRole('administrator'), async (_req, res, next) => {
  try {
    const items = await withTx(async (client) => {
      return (await client.query(
        `SELECT id, email, full_name, role, status, created_at::text FROM users ORDER BY created_at DESC`
      )).rows;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/admin/users', requireAuth, requireRole('administrator'), async (req, res, next) => {
  try {
    const body = z.object({
      email: z.string().email(),
      fullName: z.string().min(2),
      password: z.string().min(8),
      role: z.enum(['viewer', 'content_editor', 'media_ops_engineer', 'subscription_support', 'administrator']),
    }).parse(req.body);
    const actor = req.user!;
    const pwHash = await hashPassword(body.password);

    const user = await withTx(async (client) => {
      const r = await client.query(
        `INSERT INTO users (email, full_name, password_hash, role) VALUES ($1, $2, $3, $4)
         RETURNING id, email, full_name, role, status, created_at::text`,
        [body.email.toLowerCase(), body.fullName, pwHash, body.role]
      );
      await writeAuditLog(client, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: r.rows[0].id,
        afterState: r.rows[0],
        requestId: req.requestId,
      });
      return r.rows[0];
    });
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/admin/users/:id', requireAuth, requireRole('administrator'), async (req, res, next) => {
  try {
    const body = z.object({
      role: z.enum(['viewer', 'content_editor', 'media_ops_engineer', 'subscription_support', 'administrator']).optional(),
      status: z.enum(['ACTIVE', 'DISABLED']).optional(),
    }).parse(req.body);
    const actor = req.user!;

    const user = await withTx(async (client) => {
      const r = await client.query(
        `UPDATE users SET role = COALESCE($1, role), status = COALESCE($2, status), updated_at = now()
         WHERE id = $3 RETURNING id, email, full_name, role, status`,
        [body.role ?? null, body.status ?? null, req.params.id]
      );
      if (r.rowCount === 0) throw Errors.notFound('User not found');
      await writeAuditLog(client, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'USER_UPDATED',
        entityType: 'user',
        entityId: String(req.params.id),
        afterState: r.rows[0],
        requestId: req.requestId,
      });
      return r.rows[0];
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/admin/audit', requireAuth, requireRole('administrator', 'subscription_support'), async (_req, res, next) => {
  try {
    const items = await withTx(async (client) => {
      return (await client.query(
        `SELECT id, actor_id, actor_role, action, entity_type, entity_id, request_id, created_at::text
         FROM audit_log ORDER BY created_at DESC LIMIT 80`
      )).rows;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/admin/notifications', requireAuth, requireRole('administrator', 'subscription_support'), async (_req, res, next) => {
  try {
    const items = await withTx(async (client) => {
      return (await client.query(
        `SELECT id, channel, template, recipient, subject, status, created_at::text
         FROM notification_logs ORDER BY created_at DESC LIMIT 50`
      )).rows;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});
