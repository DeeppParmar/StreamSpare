import { Router } from 'express';
import { z } from 'zod';
import { withTx } from '../db/pool.js';
import { Errors } from '../utils/errors.js';
import { requireAuth, requireRole } from '../security/auth.js';
import { writeAuditLog } from '../security/audit.js';
import { callPyMedia } from './pyClient.js';

export const opsRouter = Router();

opsRouter.get('/ops/jobs', requireAuth, requireRole('media_ops_engineer', 'content_editor', 'administrator'), async (_req, res, next) => {
  try {
    const items = await withTx(async (client) => {
      return (await client.query(
        `SELECT j.id, j.asset_id, j.content_id, j.job_type, j.idempotency_key, j.status,
                j.attempts, j.max_attempts, j.last_error, j.result, j.created_at::text, j.updated_at::text,
                c.title AS content_title, c.slug AS content_slug, a.source_filename
         FROM processing_jobs j
         JOIN content_items c ON c.id = j.content_id
         JOIN media_assets a ON a.id = j.asset_id
         ORDER BY j.created_at DESC LIMIT 60`
      )).rows;
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

opsRouter.post('/ops/jobs', requireAuth, requireRole('media_ops_engineer', 'administrator'), async (req, res, next) => {
  try {
    const body = z.object({
      assetId: z.string().uuid(),
      jobType: z.enum(['TRANSCODE', 'THUMBNAIL', 'METADATA_EXTRACT']).default('TRANSCODE'),
      idempotencyKey: z.string().min(4).max(120),
    }).parse(req.body);
    const actor = req.user!;

    const out = await withTx(async (client) => {
      const existing = await client.query(`SELECT * FROM processing_jobs WHERE idempotency_key = $1`, [body.idempotencyKey]);
      if ((existing.rowCount ?? 0) > 0) {
        return { duplicate: true, job: existing.rows[0] };
      }
      const aRes = await client.query<{ content_id: string }>(`SELECT content_id FROM media_assets WHERE id = $1`, [body.assetId]);
      if (aRes.rowCount === 0) throw Errors.notFound('Media asset not found');

      const job = (await client.query(
        `INSERT INTO processing_jobs (asset_id, content_id, job_type, idempotency_key, status, attempts, created_by)
         VALUES ($1, $2, $3, $4, 'QUEUED', 0, $5) RETURNING *`,
        [body.assetId, aRes.rows[0].content_id, body.jobType, body.idempotencyKey, actor.id]
      )).rows[0];
      return { duplicate: false, job };
    });

    res.status(out.duplicate ? 200 : 201).json(out);
  } catch (err) {
    next(err);
  }
});

opsRouter.post('/ops/jobs/:id/retry', requireAuth, requireRole('media_ops_engineer', 'administrator'), async (req, res, next) => {
  try {
    const actor = req.user!;
    const out = await withTx(async (client) => {
      const jRes = await client.query<{
        id: string; asset_id: string; content_id: string; status: string; attempts: number; max_attempts: number; slug: string;
      }>(
        `SELECT j.*, c.slug FROM processing_jobs j JOIN content_items c ON c.id = j.content_id WHERE j.id = $1 FOR UPDATE`,
        [req.params.id]
      );
      if (jRes.rowCount === 0) throw Errors.notFound('Processing job not found');
      const job = jRes.rows[0];
      if (job.status === 'COMPLETED') return job;

      const pyOut = await callPyMedia(
        '/v1/media/transcode',
        { job_id: job.id, slug: job.slug },
        () => ({ status: 'COMPLETED', profiles: ['1080p', '720p', '480p', 'HLS'], duration_ms: 420 }),
        req.requestId
      );

      for (const [profile, bitrate] of [['1080p', 5500], ['720p', 2800], ['480p', 1200], ['HLS', 4200]] as const) {
        await client.query(
          `INSERT INTO renditions (asset_id, content_id, profile, bitrate_kbps, cdn_path, status)
           VALUES ($1, $2, $3, $4, $5, 'READY')
           ON CONFLICT (asset_id, profile) DO UPDATE SET status = 'READY'`,
          [job.asset_id, job.content_id, profile, bitrate, `/cdn/sandbox/${job.slug}/${profile}/index.m3u8`]
        );
      }

      const upd = (await client.query(
        `UPDATE processing_jobs
         SET status = 'COMPLETED', attempts = attempts + 1, last_error = NULL, result = $1::jsonb, updated_at = now()
         WHERE id = $2 RETURNING *`,
        [JSON.stringify(pyOut), job.id]
      )).rows[0];

      await client.query(
        `UPDATE content_items SET status = 'PUBLISHED', published_at = COALESCE(published_at, now()), updated_at = now()
         WHERE id = $1 AND status = 'PROCESSING'`,
        [job.content_id]
      );

      await writeAuditLog(client, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'TRANSCODE_JOB_RETRIED',
        entityType: 'processing_job',
        entityId: job.id,
        afterState: upd,
        requestId: req.requestId,
      });
      return upd;
    });

    res.json({ job: out });
  } catch (err) {
    next(err);
  }
});

opsRouter.post('/ops/jobs/:id/fail', requireAuth, requireRole('media_ops_engineer', 'administrator'), async (req, res, next) => {
  try {
    const out = await withTx(async (client) => {
      const r = await client.query(
        `UPDATE processing_jobs
         SET status = CASE WHEN attempts + 1 >= max_attempts THEN 'DEAD_LETTER' ELSE 'FAILED' END,
             attempts = attempts + 1,
             last_error = 'Simulated worker node timeout',
             updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
      if (r.rowCount === 0) throw Errors.notFound('Processing job not found');
      return r.rows[0];
    });
    res.json({ job: out });
  } catch (err) {
    next(err);
  }
});

opsRouter.get('/ops/analytics', requireAuth, requireRole('media_ops_engineer', 'content_editor', 'subscription_support', 'administrator'), async (req, res, next) => {
  try {
    const data = await withTx(async (client) => {
      const counts = (await client.query<{
        total_content: string; published_content: string; active_streams: string;
        active_subs: string; expired_subs: string; failed_jobs: string; completed_jobs: string;
      }>(
        `SELECT
          (SELECT COUNT(*) FROM content_items)::text AS total_content,
          (SELECT COUNT(*) FROM content_items WHERE status = 'PUBLISHED')::text AS published_content,
          (SELECT COUNT(*) FROM playback_sessions WHERE status = 'ACTIVE' AND expires_at > now())::text AS active_streams,
          (SELECT COUNT(*) FROM subscriptions WHERE status = 'ACTIVE' AND current_period_end > now())::text AS active_subs,
          (SELECT COUNT(*) FROM subscriptions WHERE status = 'EXPIRED')::text AS expired_subs,
          (SELECT COUNT(*) FROM processing_jobs WHERE status IN ('FAILED','DEAD_LETTER'))::text AS failed_jobs,
          (SELECT COUNT(*) FROM processing_jobs WHERE status = 'COMPLETED')::text AS completed_jobs`
      )).rows[0];

      const byCategory = (await client.query<{ category: string; count: string }>(
        `SELECT category, COUNT(*)::text AS count FROM content_items GROUP BY category ORDER BY COUNT(*) DESC`
      )).rows;

      const pyAnalytics = await callPyMedia(
        '/v1/analytics/summary',
        { counts, by_category: byCategory },
        () => ({
          total_content: Number(counts.total_content),
          published_content: Number(counts.published_content),
          active_streams: Number(counts.active_streams),
          active_subs: Number(counts.active_subs),
          expired_subs: Number(counts.expired_subs),
          failed_jobs: Number(counts.failed_jobs),
          completed_jobs: Number(counts.completed_jobs),
          job_success_rate:
            Number(counts.completed_jobs) + Number(counts.failed_jobs) === 0
              ? 100
              : Math.round((Number(counts.completed_jobs) / (Number(counts.completed_jobs) + Number(counts.failed_jobs))) * 100),
          by_category: byCategory.map((c) => ({ category: c.category, count: Number(c.count) })),
        }),
        req.requestId
      );
      return pyAnalytics;
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});
