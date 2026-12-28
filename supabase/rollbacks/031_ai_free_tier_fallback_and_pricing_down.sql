-- supabase/rollbacks/031_ai_free_tier_fallback_and_pricing_down.sql
BEGIN;

-- Preserve FK history on public.ai_generations, public.ai_requests, and private.ai_budget_reservations:
-- deactivate referenced openai_compatible fallback row, delete only if unreferenced.
UPDATE public.ai_models m
   SET is_active = false,
       updated_at = now()
 WHERE m.provider_key = 'openai_compatible'
   AND m.model_identifier = 'openai-compat-free-fallback'
   AND (
     EXISTS (SELECT 1 FROM public.ai_generations g WHERE g.model_id = m.id)
     OR EXISTS (SELECT 1 FROM public.ai_requests r WHERE r.model_id = m.id)
     OR EXISTS (SELECT 1 FROM private.ai_budget_reservations br WHERE br.model_id = m.id)
   );

DELETE FROM public.ai_models m
 WHERE m.provider_key = 'openai_compatible'
   AND m.model_identifier = 'openai-compat-free-fallback'
   AND NOT EXISTS (SELECT 1 FROM public.ai_generations g WHERE g.model_id = m.id)
   AND NOT EXISTS (SELECT 1 FROM public.ai_requests r WHERE r.model_id = m.id)
   AND NOT EXISTS (SELECT 1 FROM private.ai_budget_reservations br WHERE br.model_id = m.id);

-- Restore pre-031 Gemini fallback ranks (from migration 027) and post-030 unknown pricing state.
UPDATE public.ai_models
   SET fallback_rank = CASE model_identifier
         WHEN 'gemini-3.8-flash' THEN 1
         WHEN 'gemini-3.5-flash-lite' THEN 2
         WHEN 'gemini-3.1-flash-lite' THEN 3
         ELSE fallback_rank
       END,
       pricing_status = 'unknown',
       pricing_verified_at = NULL,
       pricing_source = NULL,
       updated_at = now()
 WHERE provider_key = 'google'
   AND model_identifier IN (
     'gemini-3.8-flash',
     'gemini-3.5-flash-lite',
     'gemini-3.1-flash-lite'
   );

-- Remove migration-031 seeded budget ceilings only if untouched by an operator.
DELETE FROM public.system_configurations
 WHERE config_key IN (
   'ai_budget.daily_usd_ceiling',
   'ai_budget.monthly_usd_ceiling'
 )
   AND description LIKE '%(migration 031)%'
   AND updated_by IS NULL;

COMMIT;
