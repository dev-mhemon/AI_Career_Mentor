-- scripts/ai/seed-synthetic-live-models.sql
--
-- NON-PRODUCTION ONLY: Controlled seed for AI_EXECUTION_MODE=synthetic_live (C08 §18.1, SEC-02).
-- Never run this script against a production database.
--
-- Executable safety guarantees enforced BEFORE any INSERT inside the transaction:
--   1. Requires explicit session opt-in: app.allow_synthetic_live_seed = 'yes'.
--   2. Aborts if public.users contains ANY real-user account, phone-attached account,
--      null-email account, phone-auth placeholder domain (@phone.invalid, @synthetic.mentor),
--      or non-reserved email domain (must end in .local, .invalid, .test, or .example).
--   3. Aborts if public.user_auth_providers contains ANY phone, google, or facebook identity link.
--   4. Runs atomically inside BEGIN ... COMMIT so any failed guard leaves zero partial changes.
--
-- Safe execution procedure (disposable local/non-production PostgreSQL ONLY):
--   PGOPTIONS="-c app.allow_synthetic_live_seed=yes" \
--     psql "postgresql://postgres:<local_password>@127.0.0.1:56322/postgres" \
--     -v ON_ERROR_STOP=1 \
--     -f scripts/ai/seed-synthetic-live-models.sql
--
-- Inserts dedicated Google Gemini evaluation rows under provider_key = 'google_synthetic_live'
-- with real_user_data_approved = false so:
--   1. Frozen migrations 000–027 and production real_user_data_approved=true rows remain untouched.
--   2. AI_EXECUTION_MODE=real_user strictly rejects these rows (real_user_data_approved = false
--      and provider_key <> 'google').
--   3. AI_EXECUTION_MODE=synthetic_live (with AI_SYNTHETIC_LIVE_APPROVED=true in non-production)
--      selects ONLY active non-synthetic rows with real_user_data_approved = false and routes
--      exclusively server-verified synthetic accounts to live Google Gemini via Vercel AI SDK.

BEGIN;

DO $$
DECLARE
  v_allow text := current_setting('app.allow_synthetic_live_seed', true);
  v_real_user_count bigint;
  v_disallowed_provider_count bigint;
BEGIN
  IF v_allow IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION
      'Refusing to seed synthetic-live AI models: explicit session opt-in required (set app.allow_synthetic_live_seed = ''yes'').';
  END IF;

  SELECT count(*)
    INTO v_real_user_count
    FROM public.users u
   WHERE u.phone IS NOT NULL
      OR u.email IS NULL
      OR lower(btrim(u.email::text)) !~ '^[^@\s]+@[^@\s]+\.(local|invalid|test|example)$'
      OR lower(btrim(u.email::text)) LIKE '%@phone.invalid'
      OR lower(btrim(u.email::text)) LIKE '%.phone.invalid'
      OR lower(btrim(u.email::text)) LIKE '%@synthetic.mentor'
      OR lower(btrim(u.email::text)) LIKE '%.synthetic.mentor';

  IF v_real_user_count > 0 THEN
    RAISE EXCEPTION
      'Refusing to seed synthetic-live AI models: target database contains % non-synthetic or real-user account(s) in public.users.',
      v_real_user_count;
  END IF;

  SELECT count(*)
    INTO v_disallowed_provider_count
    FROM public.user_auth_providers p
   WHERE p.provider IN (
     'phone'::public.auth_provider,
     'google'::public.auth_provider,
     'facebook'::public.auth_provider
   );

  IF v_disallowed_provider_count > 0 THEN
    RAISE EXCEPTION
      'Refusing to seed synthetic-live AI models: target database contains % phone/OAuth identity link(s) in public.user_auth_providers.',
      v_disallowed_provider_count;
  END IF;
END
$$;

INSERT INTO public.ai_models (
  provider_key,
  model_identifier,
  display_name,
  input_price_per_m_units,
  output_price_per_m_units,
  approved_tasks,
  real_user_data_approved,
  fallback_rank,
  is_active
) VALUES
  (
    'google_synthetic_live',
    'gemini-3.8-flash',
    'Google Gemini 3.8 Flash (Synthetic-Live Non-Production)',
    0.750000,
    3.750000,
    ARRAY[
      'goal_interpretation',
      'roadmap_generate',
      'roadmap_revision',
      'merge_proposal',
      'topic_content',
      'quiz_generate',
      'practice_review',
      'mentor_chat',
      'technology_update'
    ]::public.ai_task[],
    false,
    1,
    true
  ),
  (
    'google_synthetic_live',
    'gemini-3.5-flash-lite',
    'Google Gemini 3.5 Flash-Lite (Synthetic-Live Non-Production)',
    0.300000,
    2.500000,
    ARRAY[
      'goal_interpretation',
      'roadmap_generate',
      'roadmap_revision',
      'merge_proposal',
      'topic_content',
      'quiz_generate',
      'practice_review',
      'mentor_chat',
      'technology_update'
    ]::public.ai_task[],
    false,
    2,
    true
  ),
  (
    'google_synthetic_live',
    'gemini-3.1-flash-lite',
    'Google Gemini 3.1 Flash-Lite (Synthetic-Live Non-Production)',
    0.250000,
    1.500000,
    ARRAY[
      'goal_interpretation',
      'roadmap_generate',
      'roadmap_revision',
      'merge_proposal',
      'topic_content',
      'quiz_generate',
      'practice_review',
      'mentor_chat',
      'technology_update'
    ]::public.ai_task[],
    false,
    3,
    true
  )
ON CONFLICT (provider_key, model_identifier) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  input_price_per_m_units = EXCLUDED.input_price_per_m_units,
  output_price_per_m_units = EXCLUDED.output_price_per_m_units,
  approved_tasks = EXCLUDED.approved_tasks,
  real_user_data_approved = false,
  fallback_rank = EXCLUDED.fallback_rank,
  is_active = true,
  updated_at = now();

COMMIT;
