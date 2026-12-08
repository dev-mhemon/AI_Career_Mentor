-- supabase/rollbacks/030_r39_zero_cost_remediation_down.sql
-- Rollback for 030_r39_zero_cost_remediation.sql:
-- Restores prior 023 private.has_approved_session(uuid), default database TEMP grants,
-- default autovacuum reloptions, default idle_in_transaction_session_timeout, and drops
-- the additive attempt_key/pricing_known columns on public.ai_generations.
BEGIN;

-- P4-007, P5-003, P6-F4 & P6R-F3: Non-destructive, TOCTOU-safe, deadlock-free rollback preflight guard.
-- Coordinates with the EXACT global financial lock hierarchy used by QuotaGuardService and
-- private.reconcile_expired_ai_budget_reservations():
--   1. pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0))
--   2. private.ai_budget_state (ACCESS EXCLUSIVE)
--   3. private.ai_budget_reservations (ACCESS EXCLUSIVE)
--   4. Remaining rollback-protected tables in deterministic order
-- All locks and preservation checks run within the same transaction before any destructive DDL.
DO $$
DECLARE
  v_reservation_count bigint := 0;
  v_budget_breach_evidence_count bigint := 0;
  v_oauth_token_count bigint := 0;
  v_generation_evidence_count bigint := 0;
  v_model_pricing_evidence_count bigint := 0;
BEGIN
  -- 1. Acquire the shared transaction-scoped global financial advisory lock FIRST so concurrent
  --    financial transactions (reserveAttemptBudget / settleAttemptBudget / reconciliation) and
  --    this rollback serialize cleanly without lock-order inversion or deadlock (`P6R-F3`).
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0));

  -- 2. Acquire financial table locks in exact application order: ai_budget_state -> ai_budget_reservations.
  IF to_regclass('private.ai_budget_state') IS NOT NULL THEN
    LOCK TABLE private.ai_budget_state IN ACCESS EXCLUSIVE MODE;
  END IF;
  IF to_regclass('private.ai_budget_reservations') IS NOT NULL THEN
    LOCK TABLE private.ai_budget_reservations IN ACCESS EXCLUSIVE MODE;
  END IF;

  -- 3. Acquire remaining rollback-protected table locks in deterministic order after financial locks.
  IF to_regclass('private.oauth_revocation_tokens') IS NOT NULL THEN
    LOCK TABLE private.oauth_revocation_tokens IN ACCESS EXCLUSIVE MODE;
  END IF;
  IF to_regclass('public.ai_generations') IS NOT NULL THEN
    LOCK TABLE public.ai_generations IN ACCESS EXCLUSIVE MODE;
  END IF;
  IF to_regclass('public.ai_models') IS NOT NULL THEN
    LOCK TABLE public.ai_models IN ACCESS EXCLUSIVE MODE;
  END IF;

  -- 2. Execute data-preservation checks strictly AFTER holding ACCESS EXCLUSIVE locks.
  IF to_regclass('private.ai_budget_reservations') IS NOT NULL THEN
    SELECT count(*) INTO v_reservation_count FROM private.ai_budget_reservations;
  END IF;
  IF to_regclass('private.ai_budget_state') IS NOT NULL THEN
    SELECT count(*)
      INTO v_budget_breach_evidence_count
      FROM private.ai_budget_state
     WHERE id <> 'global'
        OR breached_at IS NOT NULL
        OR breach_reason IS NOT NULL
        OR breach_period_day IS NOT NULL
        OR breach_attempt_key IS NOT NULL
        OR breach_overrun_usd > 0
        OR cleared_at IS NOT NULL
        OR cleared_by IS NOT NULL;
  END IF;
  IF to_regclass('private.oauth_revocation_tokens') IS NOT NULL THEN
    SELECT count(*) INTO v_oauth_token_count FROM private.oauth_revocation_tokens;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'ai_generations'
       AND column_name = 'attempt_key'
  ) THEN
    EXECUTE 'SELECT count(*) FROM public.ai_generations WHERE attempt_key IS NOT NULL OR pricing_known = false'
      INTO v_generation_evidence_count;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'ai_models'
       AND column_name = 'pricing_status'
  ) THEN
    EXECUTE $q$
      SELECT count(*)
        FROM public.ai_models
       WHERE (
         provider_key <> 'synthetic'
         AND (
           pricing_status <> 'unknown'
           OR pricing_verified_at IS NOT NULL
           OR NULLIF(btrim(COALESCE(pricing_source, '')), '') IS NOT NULL
         )
       )
       OR (
         provider_key = 'synthetic'
         AND (
           pricing_status NOT IN ('unknown', 'verified_free')
           OR (
             NULLIF(btrim(COALESCE(pricing_source, '')), '') IS NOT NULL
             AND pricing_source <> 'internal_synthetic_offline'
           )
         )
       )
    $q$
      INTO v_model_pricing_evidence_count;
  END IF;

  IF v_reservation_count > 0
     OR v_budget_breach_evidence_count > 0
     OR v_oauth_token_count > 0
     OR v_generation_evidence_count > 0
     OR v_model_pricing_evidence_count > 0 THEN
    RAISE EXCEPTION
      'ROLLBACK_BLOCKED_DATA_PRESERVATION: Refusing destructive rollback of 030_r39_zero_cost_remediation because protected evidence exists (ai_budget_reservations=%, ai_budget_state_breaches=%, oauth_revocation_tokens=%, ai_generations_accounting=%, ai_models_pricing_provenance=%). Export/archive financial and pricing provenance records securely (never dump raw OAuth tokens to unsecured files), obtain explicit owner approval, and clear evidence before retrying.',
      v_reservation_count,
      v_budget_breach_evidence_count,
      v_oauth_token_count,
      v_generation_evidence_count,
      v_model_pricing_evidence_count
      USING ERRCODE = 'P0001';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION private.admin_usage_summary(p_from date, p_to date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to),
    'users', jsonb_build_object(
      'total', (SELECT count(*) FROM public.users),
      'active_last_7_days', (SELECT count(*) FROM public.users WHERE last_active_at >= now() - interval '7 days')),
    'counts', jsonb_build_object(
      'roadmaps_locked', (SELECT count(*) FROM public.roadmaps
                           WHERE locked_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND locked_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'quizzes_submitted', (SELECT count(*) FROM public.quiz_attempts
                             WHERE submitted_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND submitted_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'mentor_messages', (SELECT count(*) FROM public.messages
                           WHERE created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'technology_updates_generated', (SELECT count(*) FROM public.technology_updates
                                        WHERE created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC'))),
    'ai', jsonb_build_object(
      'requests',       (SELECT count(*) FROM public.ai_requests WHERE created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'failures',       (SELECT count(*) FROM public.ai_requests WHERE status = 'failed'
                           AND created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'fallbacks_used', (SELECT count(*) FROM public.ai_requests WHERE fallback_used
                           AND created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'usage_units', (SELECT jsonb_build_object('input', COALESCE(sum(input_units),0), 'output', COALESCE(sum(output_units),0))
                        FROM public.ai_requests WHERE created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'estimated_cost_usd', (SELECT COALESCE(sum(cost_usd),0) FROM public.ai_requests
                               WHERE created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')),
      'by_day', (SELECT COALESCE(jsonb_agg(x ORDER BY x.day),'[]'::jsonb) FROM (
 SELECT d.day::date AS day, count(r.id) AS requests,
        count(r.id) FILTER (WHERE r.status='failed') AS failures,
        count(r.id) FILTER (WHERE r.fallback_used) AS fallbacks_used,
        COALESCE(sum(r.input_units),0) AS input_units,
        COALESCE(sum(r.output_units),0) AS output_units,
        COALESCE(sum(r.cost_usd),0) AS estimated_cost_usd
 FROM generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') d(day)
 LEFT JOIN public.ai_requests r
   ON r.created_at >= (d.day AT TIME ZONE 'UTC')
  AND r.created_at < ((d.day + interval '1 day') AT TIME ZONE 'UTC')
 GROUP BY d.day) x),
      'by_feature', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
                       SELECT feature_key, count(*) AS requests, COALESCE(sum(cost_usd),0) AS estimated_cost_usd
                         FROM public.ai_requests
                        WHERE feature_key IS NOT NULL AND created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')
                        GROUP BY feature_key) x),
      'by_provider', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
                       SELECT provider_key AS provider_id, count(*) AS requests, COALESCE(sum(cost_usd),0) AS estimated_cost_usd
                         FROM public.ai_requests
                        WHERE provider_key IS NOT NULL AND created_at >= (p_from::timestamp AT TIME ZONE 'UTC') AND created_at < ((p_to + 1)::timestamp AT TIME ZONE 'UTC')
                        GROUP BY provider_key) x)));
$$;

REVOKE ALL ON FUNCTION private.admin_usage_summary(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.admin_usage_summary(date, date) TO service_role;

DROP FUNCTION IF EXISTS private.reconcile_expired_ai_budget_reservations();
DROP TABLE IF EXISTS private.ai_budget_reservations;
DROP TABLE IF EXISTS private.ai_budget_state;
DROP TABLE IF EXISTS private.oauth_revocation_tokens;

DROP INDEX IF EXISTS public.uq_ai_generations_attempt_key;

ALTER TABLE public.ai_generations
  DROP COLUMN IF EXISTS pricing_known,
  DROP COLUMN IF EXISTS attempt_key;

ALTER TABLE public.ai_models
  DROP CONSTRAINT IF EXISTS ck_ai_models_verified_pricing_provenance,
  DROP COLUMN IF EXISTS pricing_source,
  DROP COLUMN IF EXISTS pricing_verified_at,
  DROP COLUMN IF EXISTS pricing_status;

DO $$
BEGIN
  EXECUTE format(
    'ALTER DATABASE %I RESET idle_in_transaction_session_timeout',
    current_database()
  );
END
$$;

ALTER TABLE public.ai_requests
  RESET (autovacuum_vacuum_scale_factor, autovacuum_analyze_scale_factor);

ALTER TABLE public.messages
  RESET (autovacuum_vacuum_scale_factor, autovacuum_analyze_scale_factor);

ALTER TABLE public.quiz_answers
  RESET (autovacuum_vacuum_scale_factor, autovacuum_analyze_scale_factor);

ALTER TABLE public.ai_context_records
  RESET (autovacuum_vacuum_scale_factor, autovacuum_analyze_scale_factor);

CREATE OR REPLACE FUNCTION private.has_approved_session(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session_text text;
  v_claims_text text;
  v_claims jsonb;
BEGIN
  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RETURN false;
  END IF;

  v_claims_text := NULLIF(current_setting('request.jwt.claims', true), '');
  IF v_claims_text IS NOT NULL THEN
    BEGIN
      v_claims := v_claims_text::jsonb;
    EXCEPTION WHEN others THEN
      v_claims := NULL;
    END;
  END IF;

  v_session_text := NULLIF(trim(COALESCE(
    v_claims ->> 'session_id',
    current_setting('request.jwt.claim.session_id', true),
    ''
  )), '');

  IF v_session_text IS NOT NULL THEN
    IF v_session_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RETURN private.has_approved_session(p_user_id, v_session_text::uuid);
    ELSE
      RETURN false;
    END IF;
  END IF;

  IF to_regclass('pg_temp.__tcache__') IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
        FROM public.users u
       WHERE u.id = p_user_id
         AND u.status = 'active'
    );
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION private.has_approved_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_approved_session(uuid) TO authenticated, service_role;

DO $$
BEGIN
  EXECUTE format(
    'REVOKE TEMP ON DATABASE %I FROM service_role',
    current_database()
  );
  EXECUTE format(
    'GRANT TEMP ON DATABASE %I TO PUBLIC',
    current_database()
  );
END
$$;

COMMIT;
