import { Router } from 'express';
import { z } from 'zod';
import { withTx } from '../db/pool.js';
import { Errors } from '../utils/errors.js';
import { requireAuth, requireRole } from '../security/auth.js';
import { writeAuditLog } from '../security/audit.js';
import { withIdempotency } from '../middleware/idempotency.js';

export const subscriptionsRouter = Router();

subscriptionsRouter.get('/plans', async (_req, res, next) => {
  try {
    const items = await withTx(async (client) => {
      return (await client.query(
        `SELECT id, code, name, price_monthly::text, max_concurrent_devices, max_resolution, tier_rank
         FROM plans WHERE active = true ORDER BY tier_rank ASC`
      )).rows;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/subscriptions/subscribe', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({ planId: z.string().uuid() }).parse(req.body);
    const user = req.user!;

    const result = await withTx(async (client) => {
      return withIdempotency(client, user.id, req, async () => {
        const pRes = await client.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM plans WHERE id = $1 AND active = true`,
          [body.planId]
        );
        if (pRes.rowCount === 0) throw Errors.notFound('Plan not found');
        const plan = pRes.rows[0];

        await client.query(
          `UPDATE subscriptions SET status = 'CANCELLED', updated_at = now()
           WHERE user_id = $1 AND status = 'ACTIVE'`,
          [user.id]
        );

        const sub = (await client.query(
          `INSERT INTO subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
           VALUES ($1, $2, 'ACTIVE', now(), now() + interval '30 days')
           RETURNING *`,
          [user.id, plan.id]
        )).rows[0];

        await client.query(
          `INSERT INTO notification_logs (user_id, channel, template, recipient, subject, status)
           VALUES ($1, 'EMAIL', 'PLAN_SUBSCRIBED', $2, $3, 'SENT')`,
          [user.id, user.email, `Subscription active: ${plan.name}`]
        );

        await writeAuditLog(client, {
          actorId: user.id,
          actorRole: user.role,
          action: 'SUBSCRIPTION_ACTIVATED',
          entityType: 'subscription',
          entityId: sub.id,
          afterState: { planCode: plan.code },
          requestId: req.requestId,
        });

        return { status: 201, body: { subscription: sub, plan } };
      });
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/subscriptions/cancel', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const sub = await withTx(async (client) => {
      const r = await client.query(
        `UPDATE subscriptions SET cancel_at_period_end = true, updated_at = now()
         WHERE user_id = $1 AND status = 'ACTIVE'
         RETURNING *`,
        [user.id]
      );
      if (r.rowCount === 0) throw Errors.notFound('No active subscription found');
      await writeAuditLog(client, {
        actorId: user.id,
        actorRole: user.role,
        action: 'SUBSCRIPTION_CANCEL_SCHEDULED',
        entityType: 'subscription',
        entityId: r.rows[0].id,
        requestId: req.requestId,
      });
      return r.rows[0];
    });
    res.json({ subscription: sub });
  } catch (err) {
    next(err);
  }
});

// Idempotent payment sandbox webhook
subscriptionsRouter.post('/webhooks/payment', async (req, res, next) => {
  try {
    const body = z.object({
      eventId: z.string().min(3),
      eventType: z.enum(['invoice.paid', 'subscription.expired', 'payment.failed']),
      userId: z.string().uuid(),
      subscriptionId: z.string().uuid().optional(),
    }).parse(req.body);

    const out = await withTx(async (client) => {
      const dup = await client.query(
        `SELECT id FROM webhook_events WHERE provider = 'SANDBOX_PAY' AND provider_event_id = $1`,
        [body.eventId]
      );
      if ((dup.rowCount ?? 0) > 0) {
        return { duplicate: true, status: 'IGNORED' };
      }

      if (body.eventType === 'subscription.expired' || body.eventType === 'payment.failed') {
        await client.query(
          `UPDATE subscriptions SET status = 'EXPIRED', current_period_end = now() - interval '1 minute', updated_at = now()
           WHERE user_id = $1 AND status = 'ACTIVE'`,
          [body.userId]
        );
        await client.query(
          `UPDATE playback_sessions SET status = 'REVOKED', revoke_reason = 'SUBSCRIPTION_EXPIRED'
           WHERE user_id = $1 AND status = 'ACTIVE'`,
          [body.userId]
        );
      } else if (body.eventType === 'invoice.paid') {
        await client.query(
          `UPDATE subscriptions SET status = 'ACTIVE', current_period_end = now() + interval '30 days', updated_at = now()
           WHERE user_id = $1`,
          [body.userId]
        );
      }

      await client.query(
        `INSERT INTO webhook_events (provider, provider_event_id, event_type, payload, status)
         VALUES ('SANDBOX_PAY', $1, $2, $3::jsonb, 'PROCESSED')`,
        [body.eventId, body.eventType, JSON.stringify(body)]
      );
      return { duplicate: false, status: 'PROCESSED' };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

// Support Agent endpoints
subscriptionsRouter.get('/support/subscribers', requireAuth, requireRole('subscription_support', 'administrator'), async (req, res, next) => {
  try {
    const q = ((req.query.q as string) ?? '').trim();
    const items = await withTx(async (client) => {
      const params: unknown[] = [];
      let sql = `SELECT u.id, u.email, u.full_name, u.status AS user_status,
                        s.id AS subscription_id, s.status AS sub_status, s.current_period_end::text,
                        p.name AS plan_name, p.code AS plan_code, p.max_concurrent_devices,
                        (SELECT COUNT(*) FROM devices d WHERE d.user_id = u.id AND d.revoked_at IS NULL)::int AS active_devices
                 FROM users u
                 LEFT JOIN LATERAL (
                   SELECT * FROM subscriptions s2 WHERE s2.user_id = u.id ORDER BY s2.created_at DESC LIMIT 1
                 ) s ON true
                 LEFT JOIN plans p ON p.id = s.plan_id
                 WHERE u.role = 'viewer'`;
      if (q) {
        params.push(`%${q}%`);
        sql += ` AND (u.email ILIKE $1 OR u.full_name ILIKE $1)`;
      }
      sql += ` ORDER BY u.created_at DESC LIMIT 50`;
      return (await client.query(sql, params)).rows;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/support/subscriptions/:id/status', requireAuth, requireRole('subscription_support', 'administrator'), async (req, res, next) => {
  try {
    const body = z.object({ status: z.enum(['ACTIVE', 'EXPIRED', 'CANCELLED']) }).parse(req.body);
    const actor = req.user!;

    const sub = await withTx(async (client) => {
      const cur = await client.query<{ id: string; user_id: string; status: string }>(
        `SELECT id, user_id, status FROM subscriptions WHERE id = $1 FOR UPDATE`,
        [req.params.id]
      );
      if (cur.rowCount === 0) throw Errors.notFound('Subscription not found');
      const before = cur.rows[0];

      const upd = (await client.query(
        `UPDATE subscriptions
         SET status = $1,
             current_period_end = CASE WHEN $1 = 'ACTIVE' THEN now() + interval '30 days' WHEN $1 = 'EXPIRED' THEN now() - interval '1 hour' ELSE current_period_end END,
             cancel_at_period_end = CASE WHEN $1 = 'ACTIVE' THEN false ELSE cancel_at_period_end END,
             updated_at = now()
         WHERE id = $2 RETURNING *`,
        [body.status, req.params.id]
      )).rows[0];

      if (body.status !== 'ACTIVE') {
        await client.query(
          `UPDATE playback_sessions SET status = 'REVOKED', revoke_reason = $1 WHERE user_id = $2 AND status = 'ACTIVE'`,
          [`SUPPORT_${body.status}`, before.user_id]
        );
      }

      await writeAuditLog(client, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'SUPPORT_SUBSCRIPTION_UPDATED',
        entityType: 'subscription',
        entityId: String(req.params.id),
        beforeState: before,
        afterState: upd,
        requestId: req.requestId,
      });
      return upd;
    });
    res.json({ subscription: sub });
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/support/entitlements', requireAuth, requireRole('subscription_support', 'administrator'), async (req, res, next) => {
  try {
    const body = z.object({
      userId: z.string().uuid(),
      entitlementKey: z.string().min(3).max(60),
      days: z.number().int().min(1).max(365).default(7),
    }).parse(req.body);
    const actor = req.user!;

    const ent = await withTx(async (client) => {
      const r = await client.query(
        `INSERT INTO entitlements (user_id, entitlement_key, source, valid_until)
         VALUES ($1, $2, 'SUPPORT_OVERRIDE', now() + ($3 || ' days')::interval) RETURNING *`,
        [body.userId, body.entitlementKey, String(body.days)]
      );
      await writeAuditLog(client, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'ENTITLEMENT_GRANTED',
        entityType: 'entitlement',
        entityId: r.rows[0].id,
        afterState: r.rows[0],
        requestId: req.requestId,
      });
      return r.rows[0];
    });
    res.status(201).json({ entitlement: ent });
  } catch (err) {
    next(err);
  }
});
