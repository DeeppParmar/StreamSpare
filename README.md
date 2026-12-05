# StreamSphere (Project 14) — Video Content, Playback Entitlements & Subscription Platform

StreamSphere is a production-grade, 100% Vercel-serverless OTT streaming platform built with Next.js App Router, Express REST APIs, Python FastAPI media/recommendation service, and PostgreSQL (Supabase in production / PGlite fallback locally).

## User Roles & Workspaces
- **Viewer (`viewer@streamsphere.local`)**: `/browse`, `/watch/[id]`, `/playlists`, `/account` — discover content, stream with adaptive quality & resume progress, manage playlists, and manage plans/devices.
- **Expired Viewer (`expired@streamsphere.local`)**: Blocked server-side from playing protected content or replaying old signed URLs.
- **Content Editor (`editor@streamsphere.local`)**: `/studio` — create content metadata, upload/register media assets, and publish titles.
- **Media Ops Engineer (`ops@streamsphere.local`)**: `/ops` — monitor active streams & category analytics, inspect transcoding jobs, retry failed jobs, and run failure drills.
- **Subscription Support (`support@streamsphere.local`)**: `/support` — look up subscribers, renew/expire/cancel plans, and grant complimentary entitlement overrides.
- **Administrator (`admin@streamsphere.local`)**: `/admin` — manage users/roles, inspect plan limits, view append-only audit logs and notification logs.

Demo password for all seeded accounts: `DemoPass123!`

## Architecture & Serverless Deployment (Vercel + Supabase)
- `web/src/app/api/[[...route]]/route.ts` mounts the compiled Express API (`api/dist/app.js`) on same-origin `/api/v1/*`.
- `api/py/index.py` mounts the Python FastAPI media & recommendations engine on `/api/py/*`, with automatic deterministic fallback in `api/src/modules/pyClient.ts`.
- `api/src/db/pool.ts` connects to Supabase PostgreSQL via `DATABASE_URL` (with SSL) or falls back to PGlite in `os.tmpdir()`.

### Required Vercel Environment Variables
- `DATABASE_URL`: Supabase Postgres connection string
- `JWT_SECRET`: 32+ char secret
- `PLAYBACK_SIGNING_SECRET`: 32+ char HMAC signing secret
- `SERVICE_TOKEN`: Shared secret between Express API and FastAPI
- `CORS_ORIGIN`: Your Vercel deployment URL (`https://...vercel.app`)

## Running Tests
```bash
cd api && npm test
cd ../py && python -m pytest -v
cd ../web && npm test
```
