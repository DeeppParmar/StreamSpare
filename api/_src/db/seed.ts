import { pathToFileURL } from 'node:url';
import { dbPool, withTx } from './pool.js';
import { hashPassword, sha256Hex } from '../utils/crypto.js';

const DEMO_PASS = 'DemoPass123!';

export async function seedDatabase(): Promise<void> {
  const existing = await dbPool.query(`SELECT id FROM users LIMIT 1`);
  if ((existing.rowCount ?? 0) > 0) return;

  const pwHash = await hashPassword(DEMO_PASS);

  await withTx(async (client) => {
    // 1. Plans
    const planBasic = (await client.query<{ id: string }>(
      `INSERT INTO plans (code, name, price_monthly, max_concurrent_devices, max_resolution, tier_rank)
       VALUES ('BASIC', 'Basic HD', 9.99, 1, '720p', 1) RETURNING id`
    )).rows[0].id;
    const planPro = (await client.query<{ id: string }>(
      `INSERT INTO plans (code, name, price_monthly, max_concurrent_devices, max_resolution, tier_rank)
       VALUES ('PRO', 'Pro Full HD', 15.99, 2, '1080p', 2) RETURNING id`
    )).rows[0].id;
    const planUltra = (await client.query<{ id: string }>(
      `INSERT INTO plans (code, name, price_monthly, max_concurrent_devices, max_resolution, tier_rank)
       VALUES ('ULTRA', 'Ultra 4K Family', 22.99, 4, '4K', 3) RETURNING id`
    )).rows[0].id;

    // 2. Users (all 5 Project 14 roles + an expired-subscription viewer for capstone test)
    const uViewer = (await client.query<{ id: string }>(
      `INSERT INTO users (email, full_name, password_hash, role)
       VALUES ('viewer@streamsphere.local', 'Maya Lin', $1, 'viewer') RETURNING id`,
      [pwHash]
    )).rows[0].id;
    const uExpired = (await client.query<{ id: string }>(
      `INSERT INTO users (email, full_name, password_hash, role)
       VALUES ('expired@streamsphere.local', 'Noah Grant', $1, 'viewer') RETURNING id`,
      [pwHash]
    )).rows[0].id;
    const uEditor = (await client.query<{ id: string }>(
      `INSERT INTO users (email, full_name, password_hash, role)
       VALUES ('editor@streamsphere.local', 'Elena Rostova', $1, 'content_editor') RETURNING id`,
      [pwHash]
    )).rows[0].id;
    const uOps = (await client.query<{ id: string }>(
      `INSERT INTO users (email, full_name, password_hash, role)
       VALUES ('ops@streamsphere.local', 'Marcus Vance', $1, 'media_ops_engineer') RETURNING id`,
      [pwHash]
    )).rows[0].id;
    await client.query(
      `INSERT INTO users (email, full_name, password_hash, role)
       VALUES ('support@streamsphere.local', 'Priya Nair', $1, 'subscription_support')`,
      [pwHash]
    );
    await client.query(
      `INSERT INTO users (email, full_name, password_hash, role)
       VALUES ('admin@streamsphere.local', 'Alex Rivera', $1, 'administrator')`,
      [pwHash]
    );

    // 3. Subscriptions & Entitlements
    await client.query(
      `INSERT INTO subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
       VALUES ($1, $2, 'ACTIVE', now() - interval '5 days', now() + interval '25 days')`,
      [uViewer, planPro]
    );
    await client.query(
      `INSERT INTO entitlements (user_id, entitlement_key, source, valid_until)
       VALUES ($1, 'STREAM_HD_1080P', 'SUBSCRIPTION', now() + interval '25 days')`,
      [uViewer]
    );
    await client.query(
      `INSERT INTO subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
       VALUES ($1, $2, 'EXPIRED', now() - interval '35 days', now() - interval '5 days')`,
      [uExpired, planBasic]
    );
    // Keep unused planUltra referenced in audit log
    await client.query(
      `INSERT INTO audit_log (actor_id, actor_role, action, entity_type, entity_id, after_state, request_id)
       VALUES ($1, 'administrator', 'PLANS_SEEDED', 'plan', $2, '{"plans":["BASIC","PRO","ULTRA"]}'::jsonb, 'seed-init')`,
      [uEditor, planUltra]
    );

    // 4. Content Catalog (Movies, Series, Documentaries, Shorts)
    const catalog = [
      ['orbital-horizon', 'Orbital Horizon', 'A deep-space engineering crew races to stabilize a solar array before a coronal storm.', 'Sci-Fi', 'MOVIE', 2025, 6420, 'PG-13', 1, '#1E3A8A', ['space', 'thriller', 'hdr'], 'PUBLISHED'],
      ['the-glass-archive', 'The Glass Archive', 'An investigative journalist uncovers a century-old maritime ledger hidden beneath Venice.', 'Mystery', 'SERIES', 2025, 3120, 'TV-14', 1, '#0F766E', ['mystery', 'drama', 'europe'], 'PUBLISHED'],
      ['silicon-frontiers', 'Silicon Frontiers', 'Inside the cleanrooms and lithography labs shaping modern compute hardware.', 'Documentary', 'DOCUMENTARY', 2026, 4800, 'G', 0, '#334155', ['tech', 'engineering', 'free'], 'PUBLISHED'],
      ['alpine-transit', 'Alpine Transit', 'High-altitude rail engineers keep Europe’s steepest winter corridors open.', 'Documentary', 'DOCUMENTARY', 2024, 2940, 'G', 1, '#0369A1', ['rail', 'engineering'], 'PUBLISHED'],
      ['neon-harbor', 'Neon Harbor', 'Two harbor pilots navigate a cyber-blackout across Singapore’s busiest shipping lane.', 'Action', 'MOVIE', 2026, 5880, 'PG-13', 2, '#4338CA', ['action', 'maritime'], 'PUBLISHED'],
      ['cobalt-pulse', 'Cobalt Pulse', 'A 4K mastering showcase exploring acoustics, light, and kinetic sculpture.', 'Shorts', 'SHORT', 2026, 960, 'G', 3, '#6D28D9', ['4k', 'art', 'ultra'], 'PUBLISHED'],
      ['quantum-echoes', 'Quantum Echoes (Rough Cut)', 'Upcoming sci-fi anthology currently in transcoding review.', 'Sci-Fi', 'SERIES', 2026, 2700, 'PG-13', 1, '#475569', ['upcoming', 'draft'], 'PROCESSING'],
    ] as const;

    const contentIds: string[] = [];
    for (const c of catalog) {
      const cId = (await client.query<{ id: string }>(
        `INSERT INTO content_items (slug, title, synopsis, category, content_type, release_year, duration_seconds, maturity_rating, required_tier_rank, poster_color, tags, status, published_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $12 = 'PUBLISHED' THEN now() ELSE NULL END, $13)
         RETURNING id`,
        [c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11], uEditor]
      )).rows[0].id;
      contentIds.push(cId);

      const assetId = (await client.query<{ id: string }>(
        `INSERT INTO media_assets (content_id, source_filename, mime_type, size_bytes, sha256, storage_key, duration_seconds, resolution, scan_status, status, uploaded_by)
         VALUES ($1, $2, 'video/mp4', 104857600, $3, $4, $5, '1080p', 'CLEAN', 'VALIDATED', $6)
         RETURNING id`,
        [cId, `${c[0]}.mp4`, sha256Hex(c[0]), `sandbox-media/${c[0]}/master.mp4`, c[6], uEditor]
      )).rows[0].id;

      for (const [profile, bitrate] of [['1080p', 5500], ['720p', 2800], ['480p', 1200], ['HLS', 4200]] as const) {
        await client.query(
          `INSERT INTO renditions (asset_id, content_id, profile, bitrate_kbps, cdn_path, status)
           VALUES ($1, $2, $3, $4, $5, 'READY')`,
          [assetId, cId, profile, bitrate, `/cdn/sandbox/${c[0]}/${profile}/index.m3u8`]
        );
      }

      if (c[11] === 'PUBLISHED') {
        await client.query(
          `INSERT INTO processing_jobs (asset_id, content_id, job_type, idempotency_key, status, attempts, result, created_by)
           VALUES ($1, $2, 'TRANSCODE', $3, 'COMPLETED', 1, '{"profiles":["1080p","720p","480p","HLS"]}'::jsonb, $4)`,
          [assetId, cId, `seed-job-${c[0]}`, uOps]
        );
      } else {
        await client.query(
          `INSERT INTO processing_jobs (asset_id, content_id, job_type, idempotency_key, status, attempts, last_error, created_by)
           VALUES ($1, $2, 'TRANSCODE', $3, 'FAILED', 1, 'Transient worker timeout on segment 14', $4)`,
          [assetId, cId, `seed-job-${c[0]}`, uOps]
        );
      }
    }

    // 5. Watch Progress & Playlists for Viewer
    await client.query(
      `INSERT INTO watch_progress (user_id, content_id, position_seconds, duration_seconds, completed)
       VALUES ($1, $2, 1840, 6420, false), ($1, $3, 4800, 4800, true)`,
      [uViewer, contentIds[0], contentIds[2]]
    );

    const plId = (await client.query<{ id: string }>(
      `INSERT INTO playlists (user_id, name, description, is_public)
       VALUES ($1, 'Weekend Sci-Fi & Tech', 'Curated engineering documentaries and sci-fi features', false) RETURNING id`,
      [uViewer]
    )).rows[0].id;
    await client.query(
      `INSERT INTO playlist_items (playlist_id, content_id, sort_order) VALUES ($1, $2, 1), ($1, $3, 2)`,
      [plId, contentIds[0], contentIds[2]]
    );

    await client.query(
      `INSERT INTO notification_logs (user_id, channel, template, recipient, subject, status)
       VALUES ($1, 'EMAIL', 'SUBSCRIPTION_WELCOME', 'viewer@streamsphere.local', 'Welcome to StreamSphere Pro Full HD', 'SENT')`,
      [uViewer]
    );
  });

  console.log('StreamSphere database seeded successfully.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
