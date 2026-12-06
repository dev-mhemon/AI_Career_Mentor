-- supabase/rollbacks/028_r37_wave3_performance_indexes_down.sql
-- Rollback for 028_r37_wave3_performance_indexes.sql (R37-026).

DROP INDEX IF EXISTS public.ix_users_phone_trgm;
DROP INDEX IF EXISTS public.ix_users_email_trgm;
DROP INDEX IF EXISTS public.ix_ai_requests_preparing_locked_at;
DROP INDEX IF EXISTS public.ix_account_deletion_requests_cleanup_expires;
DROP INDEX IF EXISTS public.ix_quiz_answers_created_at_raw;
DROP INDEX IF EXISTS public.ix_messages_created_at;
