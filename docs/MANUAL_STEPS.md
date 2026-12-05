# Manual Production Deployment Steps

1. **Vercel Environment Variables**:
   - `DATABASE_URL`: Supabase Postgres pooler URI (`tjopkcmzpixxmerjvyrd`)
   - `JWT_SECRET`: 32+ character random secret
   - `PLAYBACK_SIGNING_SECRET`: 32+ character random HMAC secret
   - `SERVICE_TOKEN`: 32+ character shared secret for FastAPI
   - `CORS_ORIGIN`: Deployed Vercel origin (`https://your-app.vercel.app`)
   - Leave `NEXT_PUBLIC_API_URL` unset/empty for same-origin `/api/v1/*` routing.
2. **Database Verification**:
   - Migrations `001`–`003` and initial seed are already applied on Supabase project `tjopkcmzpixxmerjvyrd` (`ap-south-1`).
   - Run `npm --prefix api run migrate && npm --prefix api run seed` only when targeting a fresh Postgres instance.
3. **Production Media Storage**:
   - Replace sandbox `/cdn/sandbox/*` paths with your S3/CloudFront signed URL signer and real HLS packager in `api/src/modules/playback.routes.ts` and `py/app/main.py`.
