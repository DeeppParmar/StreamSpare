import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { withTx } from '../db/pool.js';
import { env } from '../config/env.js';
import { sha256Hex, signHmacHex, verifyHmacHex } from '../utils/crypto.js';
import { Errors } from '../utils/errors.js';
import { requireAuth } from '../security/auth.js';
import { writeAuditLog } from '../security/audit.js';

export const playbackRouter = Router();

function buildSignedStreamToken(payload: {
  jti: string;
  userId: string;
  contentId: string;
  deviceId: string;
  exp: number;
}): { token: string; sig: string } {
  const raw = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signHmacHex(raw, env.playbackSigningSecret);
  return { token: raw, sig };
}

function parseAndVerifyStreamToken(token: string, sig: string) {
  if (!token || !sig || !verifyHmacHex(token, sig, env.playbackSigningSecret)) {
    throw Errors.forbidden('Invalid playback signature', 'INVALID_PLAYBACK_SIGNATURE');
  }
  let parsed: { jti: string; userId: string; contentId: string; deviceId: string; exp: number };
  try {
    parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    throw Errors.forbidden('Malformed playback token', 'INVALID_PLAYBACK_TOKEN');
  }
  if (Date.now() > parsed.exp) {
    throw Errors.forbidden('Signed playback URL has expired', 'PLAYBACK_URL_EXPIRED');
  }
  return parsed;
}

playbackRouter.post('/playback/authorize', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({
      contentId: z.string().uuid(),
      deviceFingerprint: z.string().min(3).max(120).default('web-default'),
      deviceName: z.string().min(2).max(120).default('Web Browser'),
      platform: z.string().min(2).max(60).default('Web'),
    }).parse(req.body);
    const user = req.user!;

    const out = await withTx(async (client) => {
      const cRes = await client.query<{
        id: string; slug: string; title: string; status: string; required_tier_rank: number; duration_seconds: number;
      }>(
        `SELECT id, slug, title, status, required_tier_rank, duration_seconds FROM content_items WHERE id = $1`,
        [body.contentId]
      );
      if (cRes.rowCount === 0) throw Errors.notFound('Content item not found');
      const content = cRes.rows[0];
      if (content.status !== 'PUBLISHED') {
        throw Errors.unprocessable('NOT_PUBLISHED', 'Content is not published for playback');
      }

      // Check active subscription & tier
      const subRes = await client.query<{
        id: string; status: string; current_period_end: string;
        plan_code: string; plan_name: string; max_concurrent_devices: number; max_resolution: string; tier_rank: number;
      }>(
        `SELECT s.id, s.status, s.current_period_end::text, p.code AS plan_code, p.name AS plan_name,
                p.max_concurrent_devices, p.max_resolution, p.tier_rank
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
         WHERE s.user_id = $1
         ORDER BY s.created_at DESC LIMIT 1`,
        [user.id]
      );
      const sub = subRes.rows[0];
      const hasActiveSub = !!sub && sub.status === 'ACTIVE' && new Date(sub.current_period_end) > new Date();

      const entRes = await client.query<{ id: string }>(
        `SELECT id FROM entitlements WHERE user_id = $1 AND revoked_at IS NULL AND valid_until > now() LIMIT 1`,
        [user.id]
      );
      const hasManualEnt = (entRes.rowCount ?? 0) > 0;

      if (content.required_tier_rank > 0 && !hasActiveSub && !hasManualEnt) {
        throw Errors.forbidden(
          'Your subscription is expired or inactive. Renew your plan to stream protected content.',
          'SUBSCRIPTION_EXPIRED'
        );
      }

      const userTierRank = hasActiveSub ? sub.tier_rank : hasManualEnt ? 3 : 0;
      if (userTierRank < content.required_tier_rank) {
        throw Errors.forbidden(
          `This title requires a higher subscription tier than your current plan`,
          'INSUFFICIENT_PLAN_TIER'
        );
      }

      // Register or update device
      const devRes = await client.query<{ id: string; revoked_at: string | null }>(
        `INSERT INTO devices (user_id, device_fingerprint, device_name, platform, last_seen_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (user_id, device_fingerprint)
         DO UPDATE SET device_name = EXCLUDED.device_name, last_seen_at = now()
         RETURNING id, revoked_at::text`,
        [user.id, body.deviceFingerprint, body.deviceName, body.platform]
      );
      const device = devRes.rows[0];
      if (device.revoked_at) {
        throw Errors.forbidden('This device has been revoked by support', 'DEVICE_REVOKED');
      }

      // Enforce concurrent device limit (active sessions on OTHER devices)
      const maxDevices = hasActiveSub ? sub.max_concurrent_devices : 1;
      const activeOther = await client.query<{ id: string }>(
        `SELECT DISTINCT device_id AS id FROM playback_sessions
         WHERE user_id = $1 AND status = 'ACTIVE' AND expires_at > now() AND device_id <> $2`,
        [user.id, device.id]
      );
      if ((activeOther.rowCount ?? 0) >= maxDevices) {
        throw Errors.unprocessable(
          'DEVICE_LIMIT_REACHED',
          `Concurrent device limit (${maxDevices}) reached on your plan. End playback on another device first.`
        );
      }

      // End any previous active session on this same device
      await client.query(
        `UPDATE playback_sessions SET status = 'ENDED', ended_at = now()
         WHERE user_id = $1 AND device_id = $2 AND status = 'ACTIVE'`,
        [user.id, device.id]
      );

      const jti = crypto.randomUUID();
      const expMs = Date.now() + env.playbackTokenTtlSeconds * 1000;
      const { token, sig } = buildSignedStreamToken({
        jti,
        userId: user.id,
        contentId: content.id,
        deviceId: device.id,
        exp: expMs,
      });

      const session = (await client.query<{ id: string; expires_at: string }>(
        `INSERT INTO playback_sessions (user_id, content_id, device_id, token_jti, signed_url_hash, status, expires_at)
         VALUES ($1, $2, $3, $4, $5, 'ACTIVE', to_timestamp($6 / 1000.0))
         RETURNING id, expires_at::text`,
        [user.id, content.id, device.id, jti, sha256Hex(`${token}.${sig}`), expMs]
      )).rows[0];

      const renditions = (await client.query(
        `SELECT profile, bitrate_kbps, codec, cdn_path FROM renditions WHERE content_id = $1 AND status = 'READY' ORDER BY bitrate_kbps DESC`,
        [content.id]
      )).rows;

      const progRes = await client.query<{ position_seconds: number }>(
        `SELECT position_seconds FROM watch_progress WHERE user_id = $1 AND content_id = $2`,
        [user.id, content.id]
      );

      await writeAuditLog(client, {
        actorId: user.id,
        actorRole: user.role,
        action: 'PLAYBACK_AUTHORIZED',
        entityType: 'playback_session',
        entityId: session.id,
        afterState: { contentId: content.id, deviceId: device.id, expiresAt: session.expires_at },
        requestId: req.requestId,
      });

      return {
        sessionId: session.id,
        expiresAt: session.expires_at,
        maxResolution: hasActiveSub ? sub.max_resolution : '720p',
        signedManifestUrl: `/api/v1/stream/manifest?token=${encodeURIComponent(token)}&sig=${encodeURIComponent(sig)}`,
        playbackToken: token,
        playbackSig: sig,
        resumePositionSeconds: progRes.rows[0]?.position_seconds ?? 0,
        renditions,
      };
    });

    res.status(201).json(out);
  } catch (err) {
    next(err);
  }
});

// Capstone-critical endpoint: verifies live subscription & session state even if an old signed link is replayed
playbackRouter.get('/stream/manifest', async (req, res, next) => {
  try {
    const token = (req.query.token as string) ?? '';
    const sig = (req.query.sig as string) ?? '';
    const parsed = parseAndVerifyStreamToken(token, sig);

    const out = await withTx(async (client) => {
      const sRes = await client.query<{
        id: string; status: string; expires_at: string; required_tier_rank: number; slug: string; title: string;
      }>(
        `SELECT ps.id, ps.status, ps.expires_at::text, c.required_tier_rank, c.slug, c.title
         FROM playback_sessions ps
         JOIN content_items c ON c.id = ps.content_id
         WHERE ps.token_jti = $1 AND ps.user_id = $2`,
        [parsed.jti, parsed.userId]
      );
      if (sRes.rowCount === 0) throw Errors.forbidden('Playback session not found', 'SESSION_INVALID');
      const sess = sRes.rows[0];
      if (sess.status !== 'ACTIVE' || new Date(sess.expires_at) <= new Date()) {
        throw Errors.forbidden('Playback session revoked or expired', 'SESSION_EXPIRED');
      }

      if (sess.required_tier_rank > 0) {
        const subRes = await client.query<{ status: string; current_period_end: string }>(
          `SELECT status, current_period_end::text FROM subscriptions
           WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [parsed.userId]
        );
        const sub = subRes.rows[0];
        const active = !!sub && sub.status === 'ACTIVE' && new Date(sub.current_period_end) > new Date();
        const ent = await client.query(
          `SELECT id FROM entitlements WHERE user_id = $1 AND revoked_at IS NULL AND valid_until > now() LIMIT 1`,
          [parsed.userId]
        );
        if (!active && (ent.rowCount ?? 0) === 0) {
          await client.query(
            `UPDATE playback_sessions SET status = 'REVOKED', revoke_reason = 'SUBSCRIPTION_EXPIRED' WHERE id = $1`,
            [sess.id]
          );
          throw Errors.forbidden(
            'Subscription expired; replayed playback link denied',
            'SUBSCRIPTION_EXPIRED'
          );
        }
      }

      return {
        authorized: true,
        sessionId: sess.id,
        title: sess.title,
        slug: sess.slug,
        manifest: `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\n/cdn/sandbox/${sess.slug}/seg-001.ts\n#EXT-X-ENDLIST\n`,
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

playbackRouter.post('/playback/:sessionId/heartbeat', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const out = await withTx(async (client) => {
      const sRes = await client.query<{ id: string; status: string; expires_at: string; content_id: string }>(
        `SELECT id, status, expires_at::text, content_id FROM playback_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [req.params.sessionId, user.id]
      );
      if (sRes.rowCount === 0) throw Errors.notFound('Playback session not found');
      const sess = sRes.rows[0];
      if (sess.status !== 'ACTIVE' || new Date(sess.expires_at) <= new Date()) {
        throw Errors.forbidden('Playback session is no longer active', 'SESSION_EXPIRED');
      }

      const subRes = await client.query<{ status: string; current_period_end: string }>(
        `SELECT status, current_period_end::text FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [user.id]
      );
      const sub = subRes.rows[0];
      if (sub && (sub.status !== 'ACTIVE' || new Date(sub.current_period_end) <= new Date())) {
        await client.query(
          `UPDATE playback_sessions SET status = 'REVOKED', revoke_reason = 'SUBSCRIPTION_EXPIRED' WHERE id = $1`,
          [sess.id]
        );
        throw Errors.forbidden('Subscription expired during playback', 'SUBSCRIPTION_EXPIRED');
      }

      await client.query(`UPDATE playback_sessions SET last_heartbeat_at = now() WHERE id = $1`, [sess.id]);
      return { ok: true, sessionId: sess.id };
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

playbackRouter.post('/playback/:sessionId/end', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    await withTx(async (client) => {
      await client.query(
        `UPDATE playback_sessions SET status = 'ENDED', ended_at = now() WHERE id = $1 AND user_id = $2`,
        [req.params.sessionId, user.id]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

playbackRouter.get('/progress', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const items = await withTx(async (client) => {
      return (await client.query(
        `SELECT wp.content_id, wp.position_seconds, wp.duration_seconds, wp.completed, wp.updated_at::text,
                c.title, c.slug, c.category, c.poster_color
         FROM watch_progress wp
         JOIN content_items c ON c.id = wp.content_id
         WHERE wp.user_id = $1
         ORDER BY wp.updated_at DESC`,
        [user.id]
      )).rows;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

playbackRouter.post('/progress', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({
      contentId: z.string().uuid(),
      positionSeconds: z.number().int().min(0),
      durationSeconds: z.number().int().min(1),
    }).parse(req.body);
    const user = req.user!;
    const completed = body.positionSeconds / body.durationSeconds >= 0.9;

    const row = await withTx(async (client) => {
      const r = await client.query(
        `INSERT INTO watch_progress (user_id, content_id, position_seconds, duration_seconds, completed, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (user_id, content_id)
         DO UPDATE SET position_seconds = EXCLUDED.position_seconds,
                       duration_seconds = EXCLUDED.duration_seconds,
                       completed = EXCLUDED.completed,
                       updated_at = now()
         RETURNING *`,
        [user.id, body.contentId, body.positionSeconds, body.durationSeconds, completed]
      );
      return r.rows[0];
    });
    res.json({ progress: row });
  } catch (err) {
    next(err);
  }
});

// Playlists
playbackRouter.get('/playlists', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const items = await withTx(async (client) => {
      const pls = (await client.query(
        `SELECT id, name, description, is_public, created_at::text FROM playlists WHERE user_id = $1 ORDER BY created_at DESC`,
        [user.id]
      )).rows;

      const out = [];
      for (const pl of pls) {
        const entries = (await client.query(
          `SELECT pi.id, pi.content_id, pi.sort_order, c.title, c.category, c.content_type, c.duration_seconds, c.poster_color
           FROM playlist_items pi
           JOIN content_items c ON c.id = pi.content_id
           WHERE pi.playlist_id = $1 ORDER BY pi.sort_order, pi.added_at`,
          [pl.id]
        )).rows;
        out.push({ ...pl, items: entries });
      }
      return out;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

playbackRouter.post('/playlists', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({
      name: z.string().min(2).max(100),
      description: z.string().max(400).default(''),
      isPublic: z.boolean().default(false),
    }).parse(req.body);
    const user = req.user!;
    const pl = await withTx(async (client) => {
      return (await client.query(
        `INSERT INTO playlists (user_id, name, description, is_public) VALUES ($1, $2, $3, $4) RETURNING *`,
        [user.id, body.name, body.description, body.isPublic]
      )).rows[0];
    });
    res.status(201).json({ playlist: { ...pl, items: [] } });
  } catch (err) {
    next(err);
  }
});

playbackRouter.post('/playlists/:id/items', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({ contentId: z.string().uuid() }).parse(req.body);
    const user = req.user!;
    await withTx(async (client) => {
      const own = await client.query(`SELECT id FROM playlists WHERE id = $1 AND user_id = $2`, [req.params.id, user.id]);
      if (own.rowCount === 0) throw Errors.notFound('Playlist not found');
      await client.query(
        `INSERT INTO playlist_items (playlist_id, content_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [req.params.id, body.contentId]
      );
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

playbackRouter.delete('/playlists/:id/items/:contentId', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    await withTx(async (client) => {
      const own = await client.query(`SELECT id FROM playlists WHERE id = $1 AND user_id = $2`, [req.params.id, user.id]);
      if (own.rowCount === 0) throw Errors.notFound('Playlist not found');
      await client.query(`DELETE FROM playlist_items WHERE playlist_id = $1 AND content_id = $2`, [req.params.id, req.params.contentId]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
