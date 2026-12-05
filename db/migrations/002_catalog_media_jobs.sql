-- 002_catalog_media_jobs.sql: Content catalog, media assets, renditions, transcoding jobs
CREATE TABLE content_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  synopsis TEXT NOT NULL,
  category TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('MOVIE', 'SERIES', 'DOCUMENTARY', 'SHORT')),
  release_year INTEGER NOT NULL CHECK (release_year >= 1900 AND release_year <= 2100),
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds > 0),
  maturity_rating TEXT NOT NULL DEFAULT 'PG-13',
  required_tier_rank INTEGER NOT NULL DEFAULT 1 CHECK (required_tier_rank >= 0),
  poster_color TEXT NOT NULL DEFAULT '#1E3A8A',
  poster_url TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PROCESSING', 'PUBLISHED', 'ARCHIVED')),
  published_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_content_status_category ON content_items(status, category);
CREATE INDEX idx_content_title_trgm ON content_items USING gin (title gin_trgm_ops);

CREATE TABLE media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  source_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  duration_seconds INTEGER NOT NULL DEFAULT 120,
  resolution TEXT NOT NULL DEFAULT '1080p',
  scan_status TEXT NOT NULL DEFAULT 'CLEAN',
  status TEXT NOT NULL DEFAULT 'UPLOADED' CHECK (status IN ('UPLOADED', 'VALIDATED', 'FAILED')),
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE renditions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  content_id UUID NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  profile TEXT NOT NULL CHECK (profile IN ('1080p', '720p', '480p', 'HLS')),
  bitrate_kbps INTEGER NOT NULL CHECK (bitrate_kbps > 0),
  codec TEXT NOT NULL DEFAULT 'H.264/AAC',
  cdn_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'READY' CHECK (status IN ('READY', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (asset_id, profile)
);

CREATE TABLE processing_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  content_id UUID NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK (job_type IN ('TRANSCODE', 'THUMBNAIL', 'METADATA_EXTRACT')),
  idempotency_key TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'DEAD_LETTER')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  result JSONB,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_processing_jobs_status ON processing_jobs(status, created_at DESC);
