-- Migration: 20261224_job_discovery_filter_indexes
-- Purpose: Eliminate the 150-job in-memory candidate window in GET /api/jobs
-- by storing deterministic, indexed discovery filter columns on public.jobs.
--
-- Safety:
--   - Additive only (IF NOT EXISTS). No destructive changes or table locks on existing rows.
--   - DO NOT run against production without taking a backup and running during low traffic.
--   - After applying this migration, run the dry-run backfill script first:
--       node scripts/backfill-job-filter-fields.mjs
--     before updating GET /api/jobs to switch off the 150-job in-memory fallback.

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS "remoteScope" TEXT,
  ADD COLUMN IF NOT EXISTS "jobCategory" TEXT,
  ADD COLUMN IF NOT EXISTS "isTechRole" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "indiaEligibilityTier" INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS "experienceBuckets" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Composite B-Tree indexes matching GET /api/jobs hot filter & default India-first ordering paths
CREATE INDEX IF NOT EXISTS "jobs_public_expired_remote_scope_idx"
  ON public.jobs ("isPublic", "isExpired", "remoteScope");

CREATE INDEX IF NOT EXISTS "jobs_public_expired_category_idx"
  ON public.jobs ("isPublic", "isExpired", "jobCategory");

CREATE INDEX IF NOT EXISTS "jobs_public_expired_tech_role_idx"
  ON public.jobs ("isPublic", "isExpired", "isTechRole");

CREATE INDEX IF NOT EXISTS "jobs_public_expired_india_tier_posted_idx"
  ON public.jobs ("isPublic", "isExpired", "indiaEligibilityTier", "postedAt" DESC NULLS LAST, "id" ASC);

-- GIN index for fast multi-bucket experience filtering (experienceBuckets && ARRAY[...])
CREATE INDEX IF NOT EXISTS "jobs_experience_buckets_gin_idx"
  ON public.jobs USING GIN ("experienceBuckets");
