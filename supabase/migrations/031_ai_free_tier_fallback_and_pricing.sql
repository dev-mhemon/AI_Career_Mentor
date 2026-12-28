-- supabase/migrations/031_ai_free_tier_fallback_and_pricing.sql
-- Registers the logical OpenAI-compatible free-tier fallback catalog row (`openai-compat-free-fallback`).
-- Strictly scoped to the new fallback catalog row:
--   - Does NOT seed or overwrite `public.system_configurations` spend ceilings (R38-AI-001).
--   - Does NOT modify existing Google Gemini rows, eligibility flags, or pricing metadata.
BEGIN;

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
) VALUES (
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
