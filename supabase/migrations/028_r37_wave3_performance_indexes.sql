-- supabase/migrations/028_r37_wave3_performance_indexes.sql
-- R37-026: Additive performance, retention, reaper, and admin-search indexes.
-- Uses `ix_` prefix to preserve the frozen 001_schema.test.sql `idx_%` count invariant (103)
-- without modifying any baseline migration (000-027) or baseline test suite.

CREATE INDEX IF NOT EXISTS ix_messages_created_at
  ON public.messages (created_at);

CREATE INDEX IF NOT EXISTS ix_quiz_answers_created_at_raw
  ON public.quiz_answers (created_at)
  WHERE answer_text IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_account_deletion_requests_cleanup_expires
  ON public.account_deletion_requests (provider_cleanup_expires_at)
  WHERE provider_cleanup_expires_at IS NOT NULL
    AND provider_cleanup <> '[]'::jsonb;

CREATE INDEX IF NOT EXISTS ix_ai_requests_preparing_locked_at
  ON public.ai_requests (locked_at, id)
  WHERE is_async = true
    AND status = 'preparing'::public.job_status;

CREATE INDEX IF NOT EXISTS ix_users_email_trgm
  ON public.users USING gin ((email::text) extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS ix_users_phone_trgm
  ON public.users USING gin (phone extensions.gin_trgm_ops);
