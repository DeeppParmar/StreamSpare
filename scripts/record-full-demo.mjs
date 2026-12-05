import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve('web/node_modules/playwright/index.js'));

const ROOT = process.cwd();
const WEB_DIR = path.join(ROOT, 'web');
const SHOTS_DIR = path.join(ROOT, 'evidence', 'screenshots');
const VIDEO_TMP = path.join(ROOT, 'evidence', 'video-tmp');
const OUT_MP4 = path.join(ROOT, 'StreamSphere_Full_Demo.mp4');
const DOWNLOADS_MP4 = 'C:\\Users\\Abhi\\Downloads\\StreamSphere_Full_Demo.mp4';
const PORT = 3105;
const BASE_URL = `http://127.0.0.1:${PORT}`;

fs.mkdirSync(SHOTS_DIR, { recursive: true });
fs.rmSync(VIDEO_TMP, { recursive: true, force: true });
fs.mkdirSync(VIDEO_TMP, { recursive: true });

const pgliteTmp = path.join(process.env.TEMP || '/tmp', '.streamsphere-pglite-demo');
fs.rmSync(pgliteTmp, { recursive: true, force: true });

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Server did not become ready in time');
}

async function pause(ms = 1200) {
  await new Promise((r) => setTimeout(r, ms));
}

async function snap(page, name) {
  await pause(500);
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), fullPage: false });
}

async function loginAs(page, email) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await pause(600);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', 'DemoPass123!');
  const [loginRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/auth/login'), { timeout: 25000 }),
    page.click('button[type="submit"]'),
  ]);
  if (!loginRes.ok()) {
    throw new Error(`Login failed for ${email}: ${loginRes.status()}`);
  }
  await page.waitForURL((u) => !u.pathname.includes('/login'), { waitUntil: 'commit', timeout: 20000 });
  await page.waitForLoadState('networkidle');
  await pause(1200);
}

async function signOut(page) {
  const btn = page.locator('button[aria-label="Sign out"]');
  if (await btn.count()) {
    await btn.click();
    await page.waitForURL((u) => u.pathname.includes('/login'), { waitUntil: 'commit', timeout: 10000 });
    await pause(700);
  }
}

async function main() {
  console.log('Starting StreamSphere Next.js production server on port', PORT);
  const nextBin = path.join(WEB_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
  const server = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT)], {
    cwd: WEB_DIR,
    env: {
      ...process.env,
      VERCEL: '1',
      PGLITE_DATA_DIR: pgliteTmp,
      DATABASE_URL: '',
      JWT_SECRET: 'demo-jwt-secret-streamsphere-2026',
      PLAYBACK_SIGNING_SECRET: 'demo-playback-secret-streamsphere-2026',
      SERVICE_TOKEN: 'demo-service-token-streamsphere-2026',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  server.stdout.on('data', (d) => process.stdout.write(`[next] ${d}`));
  server.stderr.on('data', (d) => process.stderr.write(`[next-err] ${d}`));

  const errors = [];
  const server500s = [];
  let browser = null;

  try {
    await waitForServer(BASE_URL);
    console.log('Server ready! Recording longer 1440x900 StreamSphere walkthrough...');

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: VIDEO_TMP, size: { width: 1440, height: 900 } },
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
    page.on('response', async (res) => {
      if (res.status() >= 500) {
        server500s.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Login screen
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await pause(1400);
    await snap(page, '01-login');

    // 2. Viewer: Browse, Search, Filter, Watch Video, Playlists, Account
    await loginAs(page, 'viewer@streamsphere.local');
    await page.getByText('Recommended for you').waitFor({ timeout: 10000 });
    await pause(1200);
    await snap(page, '02-viewer-browse');

    await page.fill('input[aria-label="Search catalog"]', 'Orbital');
    await pause(1100);
    await page.fill('input[aria-label="Search catalog"]', '');
    await pause(900);

    await page.locator('a:has-text("Orbital Horizon")').first().click();
    await page.waitForLoadState('networkidle');
    await pause(1200);
    await page.click('button:has-text("Start playback"), button:has-text("Resume from")');
    await page.locator('canvas').waitFor({ timeout: 10000 });
    await pause(3500);
    await snap(page, '03-viewer-player');
    await page.click('button:has-text("Save progress")');
    await pause(1000);
    await page.click('button:has-text("Add")');
    await pause(1000);

    await page.goto(`${BASE_URL}/playlists`, { waitUntil: 'networkidle' });
    await pause(1100);
    await page.fill('input[placeholder="Friday Night Sci-Fi"]', 'Weekend Favorites');
    await page.fill('input[placeholder="Optional note"]', 'Top engineering & sci-fi picks');
    await page.click('button:has-text("Create playlist")');
    await pause(1200);
    await snap(page, '04-viewer-playlists');

    await page.goto(`${BASE_URL}/account`, { waitUntil: 'networkidle' });
    await pause(1400);
    await snap(page, '05-viewer-account');
    await signOut(page);

    // 3. Expired Viewer: Blocked from playing protected content
    await loginAs(page, 'expired@streamsphere.local');
    await page.locator('a:has-text("Orbital Horizon")').first().click();
    await page.waitForLoadState('networkidle');
    await pause(900);
    await page.click('button:has-text("Start playback")');
    await page.locator('[role="alert"]').waitFor({ timeout: 10000 });
    await pause(1800);
    await snap(page, '06-expired-blocked');
    await signOut(page);

    // 4. Content Editor: Studio -> Create title, Upload asset, Publish
    await loginAs(page, 'editor@streamsphere.local');
    await page.getByRole('heading', { name: 'Content Studio & Metadata' }).waitFor({ timeout: 10000 });
    await pause(1200);
    await page.click('button:has-text("New title")');
    await page.fill('input[placeholder="solar-drift"]', 'solar-drift');
    await page.fill('input[placeholder="Solar Drift"]', 'Solar Drift');
    await page.fill('input[placeholder="Short description..."]', 'Autonomous sailcraft crossing the heliopause.');
    await page.click('button:has-text("Save draft")');
    await page.getByText('Solar Drift').waitFor({ timeout: 10000 });
    await pause(1000);
    const solarRow = page.locator('tbody tr:has-text("Solar Drift")');
    await solarRow.locator('button:has-text("Upload")').click();
    await pause(900);
    await page.click('button:has-text("Validate & Upload")');
    await pause(1200);
    await solarRow.locator('button:has-text("Publish")').click();
    await pause(1200);
    await snap(page, '07-editor-studio');
    await signOut(page);

    // 5. Media Ops Engineer: Analytics & Retry Failed Transcoding Job
    await loginAs(page, 'ops@streamsphere.local');
    await page.getByRole('heading', { name: 'Media Operations & Transcoding Pipeline' }).waitFor({ timeout: 10000 });
    await pause(1400);
    await snap(page, '08-ops-analytics');
    const retryBtn = page.locator('button:has-text("Retry job")').first();
    if (await retryBtn.count()) {
      await retryBtn.click();
      await pause(1500);
    }
    await snap(page, '09-ops-job-retried');
    await signOut(page);

    // 6. Subscription Support: Subscriber Lookup & Grant Pass
    await loginAs(page, 'support@streamsphere.local');
    await page.getByRole('heading', { name: 'Subscriber & Entitlement Support' }).waitFor({ timeout: 10000 });
    await pause(1300);
    await page.locator('button:has-text("+7d pass")').first().click();
    await pause(1200);
    await snap(page, '10-support-desk');
    await signOut(page);

    // 7. Administrator: Users, Plans, Audit Log, Notifications
    await loginAs(page, 'admin@streamsphere.local');
    await page.getByRole('heading', { name: 'Platform Administration' }).waitFor({ timeout: 10000 });
    await pause(1200);
    await snap(page, '11-admin-users');
    await page.click('button:has-text("Plans & limits")');
    await pause(1100);
    await page.click('button:has-text("Audit log")');
    await pause(1200);
    await snap(page, '12-admin-audit');
    await page.click('button:has-text("Notifications")');
    await pause(1200);

    await context.close();
    await browser.close();
    browser = null;

    const videos = fs.readdirSync(VIDEO_TMP).filter((f) => f.endsWith('.webm'));
    if (videos.length === 0) throw new Error('No recorded webm video found');
    const webmPath = path.join(VIDEO_TMP, videos[0]);
    console.log('Encoding longer StreamSphere MP4:', webmPath);
    execSync(`ffmpeg -y -i "${webmPath}" -c:v libx264 -preset fast -crf 22 -pix_fmt yuv420p -movflags +faststart "${OUT_MP4}"`, { stdio: 'inherit' });
    fs.copyFileSync(OUT_MP4, DOWNLOADS_MP4);
    console.log('Saved MP4 to:', OUT_MP4, 'and', DOWNLOADS_MP4);

    if (errors.length > 0 || server500s.length > 0) {
      console.error('Errors:', errors, server500s);
      process.exitCode = 1;
    } else {
      console.log('ALL STREAMSPHERE E2E WORKFLOWS PASSED WITH 0 ERRORS & 0 500s!');
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
    try { fs.rmSync(VIDEO_TMP, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
