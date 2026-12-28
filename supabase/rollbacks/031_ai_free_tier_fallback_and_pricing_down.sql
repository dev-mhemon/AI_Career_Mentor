-- supabase/rollbacks/031_ai_free_tier_fallback_and_pricing_down.sql
-- Strictly reverses migration 031 (deactivates/removes only `openai_compatible` / `openai-compat-free-fallback`).
-- Serializes with `QuotaGuardService.reserveAttemptBudget()` using the canonical global financial lock
-- hierarchy so no concurrent reservation can commit referencing this model between UPDATE and DELETE.
BEGIN;

SELECT pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0));
SELECT 1 FROM private.ai_budget_state WHERE id = 'global' FOR UPDATE;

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

COMMIT;
