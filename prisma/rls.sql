BEGIN;

-- ApplyX AI — PostgreSQL Row-Level Security (RLS) Policies
-- Apply this script in Supabase SQL Editor or as a post-migration step after Prisma creates the tables.
-- Every user-owned table enforces strict isolation via auth.uid() / request.jwt.claim.sub.

-- Ensure the 'authenticated' role exists and has schema/table privileges
-- (withUserDb executes SET LOCAL ROLE authenticated so BYPASSRLS on postgres is never used)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated;

-- Helper function to read current user UUID from Supabase auth.uid() or Prisma transaction local claim
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    auth.uid(),
    NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
  );
$$;

-- Enable & Force RLS on all user-owned tables
DO $$
DECLARE
  tbl text;
  user_tables text[] := ARRAY[
    'profiles',
    'candidate_preferences',
    'educations',
    'experiences',
    'projects',
    'certifications',
    'skills',
    'resumes',
    'resume_versions',
    'job_analyses',
    'job_matches',
    'saved_jobs',
    'cover_letters',
    'generated_documents',
    'applications',
    'application_notes',
    'application_answers',
    'application_events',
    'interview_sessions',
    'interview_questions',
    'reminders',
    'ai_usage_logs',
    'notifications'
  ];
BEGIN
  FOREACH tbl IN ARRAY user_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_own', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING ("userId" = public.current_app_user_id());', tbl || '_select_own', tbl);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_own', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK ("userId" = public.current_app_user_id());', tbl || '_insert_own', tbl);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_own', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE USING ("userId" = public.current_app_user_id()) WITH CHECK ("userId" = public.current_app_user_id());', tbl || '_update_own', tbl);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_own', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE USING ("userId" = public.current_app_user_id());', tbl || '_delete_own', tbl);
  END LOOP;
END $$;

-- Jobs table: public curated jobs are readable by authenticated users; user-submitted jobs are private to owner
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS jobs_select_public_or_own ON public.jobs;
CREATE POLICY jobs_select_public_or_own ON public.jobs
  FOR SELECT
  USING ("isPublic" = true OR "userId" = public.current_app_user_id());

DROP POLICY IF EXISTS jobs_insert_own ON public.jobs;
CREATE POLICY jobs_insert_own ON public.jobs
  FOR INSERT
  WITH CHECK ("userId" = public.current_app_user_id() AND "isPublic" = false);

DROP POLICY IF EXISTS jobs_update_own ON public.jobs;
CREATE POLICY jobs_update_own ON public.jobs
  FOR UPDATE
  USING ("userId" = public.current_app_user_id())
  WITH CHECK ("userId" = public.current_app_user_id());

DROP POLICY IF EXISTS jobs_delete_own ON public.jobs;
CREATE POLICY jobs_delete_own ON public.jobs
  FOR DELETE
  USING ("userId" = public.current_app_user_id());

-- Discovery runs: readable by authenticated users for status transparency; written by server cron/admin
ALTER TABLE public.discovery_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_runs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS discovery_runs_select_all ON public.discovery_runs;
CREATE POLICY discovery_runs_select_all ON public.discovery_runs
  FOR SELECT
  USING (public.current_app_user_id() IS NOT NULL);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.discovery_runs
  FROM PUBLIC, anon, authenticated;

-- Discovery locks: server-only singleton coordination table (no client policies or grants).
-- Default privileges above grant DML on new public tables to `authenticated`, so explicit REVOKE is mandatory.
-- DEPLOYMENT PREREQUISITE: Do not assume the server DB role bypasses RLS. Before applying this SQL
-- or deploying atomic lock code, verify with a read-only query:
--   SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;
ALTER TABLE public.discovery_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_locks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.discovery_locks FROM PUBLIC, anon, authenticated, service_role;

-- Storage Bucket Setup (Private 'resumes' bucket)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'resumes',
  'resumes',
  false,
  10485760,
  ARRAY['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760;

DROP POLICY IF EXISTS "Users can manage own resume objects" ON storage.objects;
CREATE POLICY "Users can manage own resume objects" ON storage.objects
  FOR ALL
  USING (bucket_id = 'resumes' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'resumes' AND (storage.foldername(name))[1] = auth.uid()::text);

COMMIT;
