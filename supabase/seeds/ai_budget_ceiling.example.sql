-- supabase/seeds/ai_budget_ceiling.example.sql
-- Out-of-band operator seed template for C08 §15 `ai_budget.daily_usd_ceiling`
-- (and optional `ai_budget.monthly_usd_ceiling`).
--
-- IMPORTANT (`R38-AI-001`):
--   No monetary budget ceiling is invented or hardcoded in migrations.
--   Background AI workflows (`roadmap_generate`, `roadmap_revision`, `merge_proposal`,
--   `topic_content`, `quiz_generate`, `technology_update`) fail closed with
--   `503 AI_BUDGET_EXHAUSTED` until the project owner approves and applies a positive
--   USD ceiling in `public.system_configurations`.
--
-- Usage (single psql session with owner-approved values):
--   SET app.ai_daily_usd_ceiling = '<owner-approved-positive-usd>';
--   -- Optional monthly cap:
--   -- SET app.ai_monthly_usd_ceiling = '<owner-approved-positive-usd>';
--   \i supabase/seeds/ai_budget_ceiling.example.sql
--   RESET app.ai_daily_usd_ceiling;
--   RESET app.ai_monthly_usd_ceiling;

BEGIN;

DO $$
DECLARE
  v_daily_raw text := NULLIF(trim(COALESCE(current_setting('app.ai_daily_usd_ceiling', true), '')), '');
  v_monthly_raw text := NULLIF(trim(COALESCE(current_setting('app.ai_monthly_usd_ceiling', true), '')), '');
  v_daily numeric;
  v_monthly numeric;
BEGIN
  IF v_daily_raw IS NULL THEN
    RAISE EXCEPTION 'Missing app.ai_daily_usd_ceiling session setting; never invent a financial spending limit.';
  END IF;

  v_daily := v_daily_raw::numeric;
  IF v_daily <= 0 THEN
    RAISE EXCEPTION 'app.ai_daily_usd_ceiling must be > 0, got %', v_daily;
  END IF;

  INSERT INTO public.system_configurations (config_key, config_value, description)
  VALUES (
    'ai_budget.daily_usd_ceiling',
    to_jsonb(v_daily),
    'Owner-approved UTC daily AI USD spend ceiling (C08 §15)'
  )
  ON CONFLICT (config_key) DO UPDATE
    SET config_value = EXCLUDED.config_value,
        description = EXCLUDED.description,
        updated_at = now();

  IF v_monthly_raw IS NOT NULL THEN
    v_monthly := v_monthly_raw::numeric;
    IF v_monthly <= 0 THEN
      RAISE EXCEPTION 'app.ai_monthly_usd_ceiling must be > 0, got %', v_monthly;
    END IF;
    INSERT INTO public.system_configurations (config_key, config_value, description)
    VALUES (
      'ai_budget.monthly_usd_ceiling',
      to_jsonb(v_monthly),
      'Owner-approved UTC monthly AI USD spend ceiling (R38-AI-003)'
    )
    ON CONFLICT (config_key) DO UPDATE
      SET config_value = EXCLUDED.config_value,
          description = EXCLUDED.description,
          updated_at = now();
  END IF;
END
$$;

COMMIT;
