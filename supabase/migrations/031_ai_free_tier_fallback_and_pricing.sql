-- supabase/migrations/031_ai_free_tier_fallback_and_pricing.sql
-- Resilient free-tier LLM fallback & verified 2026-12-08 pricing metadata:
-- 1. Idempotently ensure default AI daily ($10) and monthly ($100) USD spend ceilings.
-- 2. Upsert the 3 Google Gemini real-user models with verified 2026-12-08 registry provenance
--    and free-tier-first ranking (gemini-3.5-flash-lite #1, gemini-3.1-flash-lite #2, gemini-3.8-flash #3).
-- 3. Insert/activate the logical OpenAI-compatible free-tier fallback model (rank 10).
BEGIN;

INSERT INTO public.system_configurations (config_key, config_value, description)
VALUES
  (
    'ai_budget.daily_usd_ceiling',
    '10'::jsonb,
    'Default AI daily USD spend ceiling (migration 031)'
  ),
  (
    'ai_budget.monthly_usd_ceiling',
    '100'::jsonb,
    'Default AI monthly USD spend ceiling (migration 031)'
  )
ON CONFLICT (config_key) DO NOTHING;

INSERT INTO public.ai_models (
  provider_key,
  model_identifier,
  display_name,
  input_price_per_m_units,
  output_price_per_m_units,
  pricing_status,
  pricing_verified_at,
  pricing_source,
  approved_tasks,
  real_user_data_approved,
  fallback_rank,
  is_active
) VALUES
  (
    'google',
    'gemini-3.5-flash-lite',
    'Google Gemini 3.5 Flash-Lite',
    0.300000,
    2.500000,
    'verified',
    '2026-12-08T00:00:00Z'::timestamptz,
    'google:gemini-3.5-flash-lite:paid:2026-12',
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
    true,
    1,
    true
  ),
  (
    'google',
    'gemini-3.1-flash-lite',
    'Google Gemini 3.1 Flash-Lite',
    0.250000,
    1.500000,
    'verified',
    '2026-12-08T00:00:00Z'::timestamptz,
    'google:gemini-3.1-flash-lite:paid:2026-12',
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
    true,
    2,
    true
  ),
  (
    'google',
    'gemini-3.8-flash',
    'Google Gemini 3.8 Flash',
    0.750000,
    3.750000,
    'verified',
    '2026-12-08T00:00:00Z'::timestamptz,
    'google:gemini-3.8-flash:paid:2026-12',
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
    true,
    3,
    true
  ),
  (
    'openai_compatible',
    'openai-compat-free-fallback',
    'OpenAI-Compatible Free Fallback',
    0.000000,
    0.000000,
    'verified_free',
    '2026-12-08T00:00:00Z'::timestamptz,
    'openai_compatible:openai-compat-free-fallback:free-tier:2026-12',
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
    true,
    10,
    true
  )
ON CONFLICT (provider_key, model_identifier) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  input_price_per_m_units = EXCLUDED.input_price_per_m_units,
  output_price_per_m_units = EXCLUDED.output_price_per_m_units,
  pricing_status = EXCLUDED.pricing_status,
  pricing_verified_at = EXCLUDED.pricing_verified_at,
  pricing_source = EXCLUDED.pricing_source,
  approved_tasks = EXCLUDED.approved_tasks,
  real_user_data_approved = true,
  fallback_rank = EXCLUDED.fallback_rank,
  is_active = true,
  updated_at = now();

COMMIT;
