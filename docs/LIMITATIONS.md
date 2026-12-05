# Known Limitations & Sandbox Boundaries

1. **Sandbox Media & CDN**: Video playback uses an interactive HTML5 Canvas stream renderer backed by server-verified HMAC-SHA256 signed manifests (`/api/v1/stream/manifest`) and adaptive rendition metadata (`1080p`, `720p`, `480p`, `HLS`) rather than an external S3/CloudFront bucket or ffmpeg live HLS segmenter.
2. **Payment & Email Gateways**: Payment events use `/api/v1/webhooks/payment` (`SANDBOX_PAY` idempotent webhook) and email notifications are persisted in `notification_logs` rather than sending real SMTP/Stripe charges.
3. **Transcoding Worker**: Media validation and transcoding jobs call the Python FastAPI service (`/v1/media/validate`, `/v1/media/transcode`) with a deterministic TypeScript fallback when deployed in serverless environments without a separate Python worker dyno.
4. **Demo Credentials**: Seeded accounts (`viewer@streamsphere.local`, `expired@streamsphere.local`, `editor@streamsphere.local`, `ops@streamsphere.local`, `support@streamsphere.local`, `admin@streamsphere.local`) share `DemoPass123!` for evaluation only.
