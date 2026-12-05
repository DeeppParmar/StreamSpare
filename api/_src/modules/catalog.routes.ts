import { Router } from 'express';
import { z } from 'zod';
import { withTx } from '../db/pool.js';
import { sha256Hex } from '../utils/crypto.js';
import { Errors } from '../utils/errors.js';
import { optionalAuth, requireAuth, requireRole } from '../security/auth.js';
import { writeAuditLog } from '../security/audit.js';
import { withIdempotency } from '../middleware/idempotency.js';
import { callPyMedia } from './pyClient.js';

export const catalogRouter = Router();

catalogRouter.get('/catalog', optionalAuth, async (req, res, next) => {
  try {
    const q = ((req.query.q as string) ?? '').trim();
    const category = ((req.query.category as string) ?? '').trim();
    const contentType = ((req.query.contentType as string) ?? '').trim();
    const statusFilter = ((req.query.status as string) ?? '').trim();
    const limit = Math.min(Number(req.query.limit ?? 30), 100);

    const isStaff = req.user && ['content_editor', 'media_ops_engineer', 'administrator'].includes(req.user.role);

    const items = await withTx(async (client) => {
      const params: unknown[] = [];
      let sql = `SELECT c.id, c.slug, c.title, c.synopsis, c.category, c.content_type, c.release_year,
                        c.duration_seconds, c.maturity_rating, c.required_tier_rank, c.poster_color,
                        c.poster_url, c.tags, c.status, c.published_at::text, c.version,
                        (SELECT COUNT(*) FROM renditions r WHERE r.content_id = c.id AND r.status = 'READY')::int AS ready_renditions
                 FROM content_items c WHERE 1=1`;
      if (!isStaff) {
        sql += ` AND c.status = 'PUBLISHED'`;
      } else if (statusFilter) {
        params.push(statusFilter);
        sql += ` AND c.status = $${params.length}`;
      }
      if (category) {
        params.push(category);
        sql += ` AND lower(c.category) = lower($${params.length})`;
      }
      if (contentType) {
        params.push(contentType);
        sql += ` AND c.content_type = $${params.length}`;
      }
      if (q) {
        params.push(`%${q}%`);
        sql += ` AND (c.title ILIKE $${params.length} OR c.synopsis ILIKE $${params.length} OR c.category ILIKE $${params.length})`;
      }
      params.push(limit);
      sql += ` ORDER BY c.published_at DESC NULLS LAST, c.created_at DESC LIMIT $${params.length}`;
      const rows = (await client.query(sql, params)).rows;

      let progressMap: Record<string, { position_seconds: number; duration_seconds: number; completed: boolean }> = {};
      if (req.user) {
        const pRes = await client.query<{ content_id: string; position_seconds: number; duration_seconds: number; completed: boolean }>(
          `SELECT content_id, position_seconds, duration_seconds, completed FROM watch_progress WHERE user_id = $1`,
          [req.user.id]
        );
        for (const pr of pRes.rows) {
          progressMap[pr.content_id] = pr;
        }
      }

      return rows.map((r) => ({ ...r, progress: progressMap[r.id] ?? null }));
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get('/catalog/:id', optionalAuth, async (req, res, next) => {
  try {
    const isStaff = req.user && ['content_editor', 'media_ops_engineer', 'administrator'].includes(req.user.role);
    const data = await withTx(async (client) => {
      const cRes = await client.query(
        `SELECT * FROM content_items WHERE id::text = $1 OR slug = $1`,
        [req.params.id]
      );
      if (cRes.rowCount === 0) throw Errors.notFound('Content item not found');
      const item = cRes.rows[0];
      if (!isStaff && item.status !== 'PUBLISHED') {
        throw Errors.notFound('Content item not published');
      }

      const assets = (await client.query(
        `SELECT id, source_filename, mime_type, size_bytes, duration_seconds, resolution, scan_status, status, created_at::text
         FROM media_assets WHERE content_id = $1 ORDER BY created_at DESC`,
        [item.id]
      )).rows;

      const renditions = (await client.query(
        `SELECT id, profile, bitrate_kbps, codec, cdn_path, status FROM renditions WHERE content_id = $1 ORDER BY bitrate_kbps DESC`,
        [item.id]
      )).rows;

      let progress = null;
      let entitled = item.required_tier_rank === 0;
      if (req.user) {
        const pRes = await client.query(
          `SELECT position_seconds, duration_seconds, completed, updated_at::text FROM watch_progress WHERE user_id = $1 AND content_id = $2`,
          [req.user.id, item.id]
        );
        progress = pRes.rows[0] ?? null;

        const subRes = await client.query<{ tier_rank: number }>(
          `SELECT p.tier_rank FROM subscriptions s JOIN plans p ON p.id = s.plan_id
           WHERE s.user_id = $1 AND s.status = 'ACTIVE' AND s.current_period_end > now()
           ORDER BY p.tier_rank DESC LIMIT 1`,
          [req.user.id]
        );
        if ((subRes.rowCount ?? 0) > 0 && subRes.rows[0].tier_rank >= item.required_tier_rank) {
          entitled = true;
        }
      }

      return { item, assets, renditions, progress, entitled };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

catalogRouter.post('/catalog', requireAuth, requireRole('content_editor', 'administrator'), async (req, res, next) => {
  try {
    const body = z.object({
      slug: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/),
      title: z.string().min(2).max(160),
      synopsis: z.string().min(5).max(1000),
      category: z.string().min(2).max(50),
      contentType: z.enum(['MOVIE', 'SERIES', 'DOCUMENTARY', 'SHORT']),
      releaseYear: z.number().int().min(1900).max(2100).default(2026),
      durationSeconds: z.number().int().min(10).default(3600),
      maturityRating: z.string().default('PG-13'),
      requiredTierRank: z.number().int().min(0).max(3).default(1),
      posterColor: z.string().default('#1E3A8A'),
      tags: z.array(z.string()).default([]),
    }).parse(req.body);
    const user = req.user!;

    const item = await withTx(async (client) => {
      const r = await client.query(
        `INSERT INTO content_items (slug, title, synopsis, category, content_type, release_year, duration_seconds, maturity_rating, required_tier_rank, poster_color, tags, status, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'DRAFT', $12)
         RETURNING *`,
        [body.slug, body.title, body.synopsis, body.category, body.contentType, body.releaseYear, body.durationSeconds, body.maturityRating, body.requiredTierRank, body.posterColor, body.tags, user.id]
      );
      await writeAuditLog(client, {
        actorId: user.id,
        actorRole: user.role,
        action: 'CONTENT_CREATED',
        entityType: 'content_item',
        entityId: r.rows[0].id,
        afterState: r.rows[0],
        requestId: req.requestId,
      });
      return r.rows[0];
    });
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

catalogRouter.patch('/catalog/:id', requireAuth, requireRole('content_editor', 'administrator'), async (req, res, next) => {
  try {
    const body = z.object({
      title: z.string().min(2).optional(),
      synopsis: z.string().min(5).optional(),
      category: z.string().min(2).optional(),
      requiredTierRank: z.number().int().min(0).max(3).optional(),
      status: z.enum(['DRAFT', 'PROCESSING', 'PUBLISHED', 'ARCHIVED']).optional(),
      version: z.number().int().optional(),
    }).parse(req.body);
    const user = req.user!;

    const item = await withTx(async (client) => {
      const cur = await client.query(`SELECT * FROM content_items WHERE id = $1 FOR UPDATE`, [req.params.id]);
      if (cur.rowCount === 0) throw Errors.notFound('Content item not found');
      const before = cur.rows[0];
      if (body.version !== undefined && before.version !== body.version) {
        throw Errors.conflict('Content item was updated by another editor', { currentVersion: before.version, current: before });
      }
      const r = await client.query(
        `UPDATE content_items
         SET title = COALESCE($1, title),
             synopsis = COALESCE($2, synopsis),
             category = COALESCE($3, category),
             required_tier_rank = COALESCE($4, required_tier_rank),
             status = COALESCE($5, status),
             published_at = CASE WHEN $5 = 'PUBLISHED' AND published_at IS NULL THEN now() ELSE published_at END,
             version = version + 1,
             updated_at = now()
         WHERE id = $6 RETURNING *`,
        [body.title ?? null, body.synopsis ?? null, body.category ?? null, body.requiredTierRank ?? null, body.status ?? null, req.params.id]
      );
      await writeAuditLog(client, {
        actorId: user.id,
        actorRole: user.role,
        action: 'CONTENT_UPDATED',
        entityType: 'content_item',
        entityId: String(req.params.id),
        beforeState: before,
        afterState: r.rows[0],
        requestId: req.requestId,
      });
      return r.rows[0];
    });
    res.json({ item });
  } catch (err) {
    next(err);
  }
});

catalogRouter.post('/media/upload', requireAuth, requireRole('content_editor', 'media_ops_engineer', 'administrator'), async (req, res, next) => {
  try {
    const body = z.object({
      contentId: z.string().uuid(),
      filename: z.string().min(3).max(200),
      mimeType: z.enum(['video/mp4', 'video/webm', 'application/x-mpegURL']),
      sizeBytes: z.number().int().min(1024).max(5 * 1024 * 1024 * 1024),
      resolution: z.enum(['720p', '1080p', '4K']).default('1080p'),
      durationSeconds: z.number().int().min(10).default(1800),
    }).parse(req.body);
    const user = req.user!;

    const result = await withTx(async (client) => {
      return withIdempotency(client, user.id, req, async () => {
        const cRes = await client.query<{ slug: string }>(`SELECT slug FROM content_items WHERE id = $1`, [body.contentId]);
        if (cRes.rowCount === 0) throw Errors.notFound('Content item not found');
        const slug = cRes.rows[0].slug;

        // Validate via Python media service (with deterministic fallback)
        const meta = await callPyMedia(
          '/v1/media/validate',
          { filename: body.filename, mime_type: body.mimeType, size_bytes: body.sizeBytes, resolution: body.resolution },
          () => ({ valid: true, scan_status: 'CLEAN', recommended_profiles: ['1080p', '720p', '480p', 'HLS'] }),
          req.requestId
        );
        if (!meta.valid) throw Errors.badRequest('Invalid media asset');

        const storageKey = `sandbox-media/${slug}/${Date.now()}-${body.filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const asset = (await client.query(
          `INSERT INTO media_assets (content_id, source_filename, mime_type, size_bytes, sha256, storage_key, duration_seconds, resolution, scan_status, status, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'VALIDATED', $10)
           RETURNING *`,
          [body.contentId, body.filename, body.mimeType, body.sizeBytes, sha256Hex(storageKey), storageKey, body.durationSeconds, body.resolution, meta.scan_status, user.id]
        )).rows[0];

        const jobIdem = `upload-${asset.id}`;
        const job = (await client.query(
          `INSERT INTO processing_jobs (asset_id, content_id, job_type, idempotency_key, status, attempts, result, created_by)
           VALUES ($1, $2, 'TRANSCODE', $3, 'COMPLETED', 1, $4::jsonb, $5)
           RETURNING *`,
          [asset.id, body.contentId, jobIdem, JSON.stringify({ profiles: meta.recommended_profiles }), user.id]
        )).rows[0];

        for (const [profile, bitrate] of [['1080p', 5500], ['720p', 2800], ['480p', 1200], ['HLS', 4200]] as const) {
          await client.query(
            `INSERT INTO renditions (asset_id, content_id, profile, bitrate_kbps, cdn_path, status)
             VALUES ($1, $2, $3, $4, $5, 'READY')`,
            [asset.id, body.contentId, profile, bitrate, `/cdn/sandbox/${slug}/${profile}/index.m3u8`]
          );
        }

        await client.query(`UPDATE content_items SET status = 'PROCESSING', updated_at = now() WHERE id = $1 AND status = 'DRAFT'`, [body.contentId]);
        await writeAuditLog(client, {
          actorId: user.id,
          actorRole: user.role,
          action: 'MEDIA_ASSET_UPLOADED',
          entityType: 'media_asset',
          entityId: asset.id,
          afterState: { filename: body.filename, storageKey, jobId: job.id },
          requestId: req.requestId,
        });

        return { status: 201, body: { asset, job } };
      });
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

catalogRouter.get('/recommendations', optionalAuth, async (req, res, next) => {
  try {
    const data = await withTx(async (client) => {
      const catalog = (await client.query<{
        id: string; title: string; category: string; content_type: string; required_tier_rank: number; poster_color: string; release_year: number; duration_seconds: number;
      }>(
        `SELECT id, title, category, content_type, required_tier_rank, poster_color, release_year, duration_seconds
         FROM content_items WHERE status = 'PUBLISHED' ORDER BY release_year DESC`
      )).rows;

      const history = req.user
        ? (await client.query<{ content_id: string; completed: boolean }>(
            `SELECT content_id, completed FROM watch_progress WHERE user_id = $1`,
            [req.user.id]
          )).rows
        : [];

      const recs = await callPyMedia(
        '/v1/recommendations',
        { user_id: req.user?.id ?? 'anonymous', catalog, history },
        () => {
          const watchedIds = new Set(history.map((h) => h.content_id));
          const watchedCats = new Set(
            catalog.filter((c) => watchedIds.has(c.id)).map((c) => c.category)
          );
          const ranked = [...catalog]
            .map((c) => {
              let score = 50;
              if (watchedCats.has(c.category) && !watchedIds.has(c.id)) score += 35;
              if (!watchedIds.has(c.id)) score += 15;
              return {
                ...c,
                score,
                reason: watchedCats.has(c.category)
                  ? `Matches your interest in ${c.category}`
                  : 'Popular on StreamSphere',
              };
            })
            .sort((a, b) => b.score - a.score)
            .slice(0, 6);
          return { items: ranked, engine: 'deterministic-fallback' };
        },
        req.requestId
      );
      return recs;
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});
