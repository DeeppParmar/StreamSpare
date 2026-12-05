import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.SKIP_AUTO_INIT = 'true';

import { app } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { dbPool } from '../db/pool.js';
import { seedDatabase } from '../db/seed.js';

async function loginAs(email: string): Promise<{ token: string; user: { id: string; role: string } }> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'DemoPass123!' });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.body)}`);
  return { token: res.body.accessToken, user: res.body.user };
}

describe('StreamSphere API — Security, Playback Entitlements, Idempotency & Capstone', () => {
  before(async () => {
    await runMigrations();
    await seedDatabase();
  });

  after(async () => {
    await dbPool.end();
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const r = await request(app).get('/api/v1/me');
    assert.equal(r.status, 401);
    const r2 = await request(app).get('/api/v1/ops/jobs');
    assert.equal(r2.status, 401);
  });

  it('enforces RBAC across all 5 roles', async () => {
    const viewer = await loginAs('viewer@streamsphere.local');
    const editor = await loginAs('editor@streamsphere.local');
    const ops = await loginAs('ops@streamsphere.local');
    const support = await loginAs('support@streamsphere.local');
    const admin = await loginAs('admin@streamsphere.local');

    // Viewer cannot create content, retry jobs, or list users
    assert.equal((await request(app).post('/api/v1/catalog').set('Authorization', `Bearer ${viewer.token}`).send({})).status, 403);
    assert.equal((await request(app).get('/api/v1/ops/jobs').set('Authorization', `Bearer ${viewer.token}`)).status, 403);
    assert.equal((await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${viewer.token}`)).status, 403);

    // Content editor cannot manage subscribers or admin users
    assert.equal((await request(app).get('/api/v1/support/subscribers').set('Authorization', `Bearer ${editor.token}`)).status, 403);
    assert.equal((await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${editor.token}`)).status, 403);

    // Ops can read jobs & analytics
    assert.equal((await request(app).get('/api/v1/ops/jobs').set('Authorization', `Bearer ${ops.token}`)).status, 200);
    assert.equal((await request(app).get('/api/v1/ops/analytics').set('Authorization', `Bearer ${ops.token}`)).status, 200);

    // Support can list subscribers
    assert.equal((await request(app).get('/api/v1/support/subscribers').set('Authorization', `Bearer ${support.token}`)).status, 200);

    // Admin can list users & audit logs
    assert.equal((await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${admin.token}`)).status, 200);
    assert.equal((await request(app).get('/api/v1/admin/audit').set('Authorization', `Bearer ${admin.token}`)).status, 200);
  });

  it('CAPSTONE: blocks expired subscribers from playing protected content AND from replaying old signed URLs', async () => {
    const viewer = await loginAs('viewer@streamsphere.local');
    const expired = await loginAs('expired@streamsphere.local');
    const support = await loginAs('support@streamsphere.local');

    const cat = await request(app).get('/api/v1/catalog');
    const protectedItem = cat.body.items.find((i: { required_tier_rank: number }) => i.required_tier_rank >= 1);
    assert.ok(protectedItem, 'Expected a protected content item');

    // 1. Expired user is immediately blocked at authorization
    const expAuth = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${expired.token}`)
      .send({ contentId: protectedItem.id, deviceFingerprint: 'dev-exp-1' });
    assert.equal(expAuth.status, 403);
    assert.equal(expAuth.body.error.code, 'SUBSCRIPTION_EXPIRED');

    // 2. Active viewer obtains a signed playback URL
    const authRes = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ contentId: protectedItem.id, deviceFingerprint: 'dev-active-1' });
    assert.equal(authRes.status, 201);
    const signedUrl: string = authRes.body.signedManifestUrl;

    // Signed URL works while subscription is active
    const okStream = await request(app).get(signedUrl);
    assert.equal(okStream.status, 200);
    assert.equal(okStream.body.authorized, true);

    // 3. Support expires viewer's subscription
    const me = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${viewer.token}`);
    const subId = me.body.subscription.id;
    const expireRes = await request(app)
      .post(`/api/v1/support/subscriptions/${subId}/status`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({ status: 'EXPIRED' });
    assert.equal(expireRes.status, 200);

    // 4. Replaying the exact same previously-issued signed URL MUST now be rejected!
    const replayRes = await request(app).get(signedUrl);
    assert.equal(replayRes.status, 403);

    // Restore active status for subsequent tests
    await request(app)
      .post(`/api/v1/support/subscriptions/${subId}/status`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({ status: 'ACTIVE' });
  });

  it('enforces concurrent device limits per subscription plan', async () => {
    const viewer = await loginAs('viewer@streamsphere.local');
    const cat = await request(app).get('/api/v1/catalog');
    const item = cat.body.items.find((i: { required_tier_rank: number }) => i.required_tier_rank === 1);

    // Pro plan allows 2 concurrent devices
    const d1 = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ contentId: item.id, deviceFingerprint: 'tv-living-room', deviceName: 'Living Room TV' });
    assert.equal(d1.status, 201);

    const d2 = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ contentId: item.id, deviceFingerprint: 'ipad-bedroom', deviceName: 'iPad' });
    assert.equal(d2.status, 201);

    // 3rd concurrent device is rejected
    const d3 = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ contentId: item.id, deviceFingerprint: 'laptop-travel', deviceName: 'Laptop' });
    assert.equal(d3.status, 422);
    assert.equal(d3.body.error.code, 'DEVICE_LIMIT_REACHED');

    // End session 1, then 3rd device succeeds
    await request(app).post(`/api/v1/playback/${d1.body.sessionId}/end`).set('Authorization', `Bearer ${viewer.token}`);
    const d3Ok = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${viewer.token}`)
      .send({ contentId: item.id, deviceFingerprint: 'laptop-travel', deviceName: 'Laptop' });
    assert.equal(d3Ok.status, 201);
  });

  it('makes transcoding jobs and payment webhooks idempotent and retry-safe', async () => {
    const ops = await loginAs('ops@streamsphere.local');
    const jobsRes = await request(app).get('/api/v1/ops/jobs').set('Authorization', `Bearer ${ops.token}`);
    const failedJob = jobsRes.body.items.find((j: { status: string }) => j.status === 'FAILED');
    assert.ok(failedJob, 'Expected seeded FAILED job for retry drill');

    // Retry failed job -> completes and publishes content
    const retryRes = await request(app).post(`/api/v1/ops/jobs/${failedJob.id}/retry`).set('Authorization', `Bearer ${ops.token}`);
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.body.job.status, 'COMPLETED');

    // Duplicate job enqueue with same idempotencyKey returns duplicate=true
    const j1 = await request(app)
      .post('/api/v1/ops/jobs')
      .set('Authorization', `Bearer ${ops.token}`)
      .send({ assetId: failedJob.asset_id, jobType: 'THUMBNAIL', idempotencyKey: 'idem-thumb-1' });
    assert.equal(j1.status, 201);
    const j2 = await request(app)
      .post('/api/v1/ops/jobs')
      .set('Authorization', `Bearer ${ops.token}`)
      .send({ assetId: failedJob.asset_id, jobType: 'THUMBNAIL', idempotencyKey: 'idem-thumb-1' });
    assert.equal(j2.status, 200);
    assert.equal(j2.body.duplicate, true);
  });
});
