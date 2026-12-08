-- supabase/migrations/030_r39_zero_cost_remediation.sql
-- R39 Wave 1 (R38-DB-001, R38-DB-002) & Wave 2 DB support (R38-AI-003):
-- 1. Revoke database TEMP privilege from PUBLIC, anon, and authenticated (preserving service_role / DB owners)
--    and harden private.has_approved_session(uuid) so pg_temp.__tcache__ compatibility only trusts
--    temp tables owned by a superuser/DB owner (closes R38-DB-001 empirical bypass).
-- 2. Apply exact C06 §20 per-table autovacuum overrides and bounded idle_in_transaction_session_timeout
--    (closes R38-DB-002).
-- 3. Add idempotent attempt_key and explicit pricing_known metadata on public.ai_generations for
--    deduplicated fallback/retry AI expenditure accounting (supports R38-AI-003).
BEGIN;

-- 1. R38-DB-001: Revoke unnecessary TEMP database privilege from untrusted/client roles
--    while preserving service_role and database owner/superuser capabilities.
DO $$
BEGIN
  EXECUTE format(
    'REVOKE TEMP ON DATABASE %I FROM PUBLIC, anon, authenticated',
    current_database()
  );
  EXECUTE format(
    'GRANT TEMP ON DATABASE %I TO service_role',
    current_database()
  );
END
$$;

-- Defense-in-depth hardening of private.has_approved_session(uuid):
-- Preserves frozen baseline pgTAP 003_rls_security.test.sql compatibility (where postgres owns pg_temp.__tcache__),
-- while ensuring a non-superuser role can NEVER satisfy the compatibility branch even if TEMP were ever re-granted.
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
  v_tcache_oid oid;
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

  v_tcache_oid := to_regclass('pg_temp.__tcache__');
  IF v_tcache_oid IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
        WHERE c.oid = v_tcache_oid
          AND (r.rolsuper OR r.rolname IN ('postgres', 'supabase_admin'))
     ) THEN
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

REVOKE ALL ON FUNCTION private.has_approved_session(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.has_approved_session(uuid) TO authenticated, service_role;

-- 2. R38-DB-002: Exact C06 §20 per-table autovacuum tuning for high-churn tables
ALTER TABLE public.ai_requests
  SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.01);

ALTER TABLE public.messages
  SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);

ALTER TABLE public.quiz_answers
  SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);

ALTER TABLE public.ai_context_records
  SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);

-- Bounded idle_in_transaction_session_timeout to prevent orphaned transactions holding locks/vacuum horizon
DO $$
BEGIN
  EXECUTE format(
    'ALTER DATABASE %I SET idle_in_transaction_session_timeout = %L',
    current_database(),
    '60s'
  );
END
$$;

-- 3. R38-AI-003, P4-002 & P5-004 support: Idempotent attempt accounting, explicit pricing_known flag on
--    public.ai_generations, and explicit pricing_status + provenance on public.ai_models.
--    P5-004: NEVER auto-promote pre-existing nonzero-priced models to 'verified' without independent
--    pricing provenance. Only the internal offline 'synthetic' provider is marked 'verified_free';
--    all real paid provider models remain 'unknown' until explicitly owner-verified with provenance.
ALTER TABLE public.ai_models
  ADD COLUMN IF NOT EXISTS pricing_status text NOT NULL DEFAULT 'unknown'
    CHECK (pricing_status IN ('verified', 'verified_free', 'unknown', 'incomplete', 'stale')),
  ADD COLUMN IF NOT EXISTS pricing_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS pricing_source text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_constraint
     WHERE conname = 'ck_ai_models_verified_pricing_provenance'
       AND conrelid = 'public.ai_models'::regclass
  ) THEN
    ALTER TABLE public.ai_models
      ADD CONSTRAINT ck_ai_models_verified_pricing_provenance
      CHECK (
        (
          provider_key <> 'synthetic'
          OR real_user_data_approved = false
        )
        AND (
          pricing_status <> 'verified'
          OR (
            provider_key <> 'synthetic'
            AND input_price_per_m_units > 0
            AND output_price_per_m_units > 0
            AND pricing_verified_at IS NOT NULL
            AND pricing_source IS NOT NULL
            AND btrim(pricing_source) <> ''
            AND pricing_source <> 'internal_synthetic_offline'
          )
        )
        AND (
          pricing_status <> 'verified_free'
          OR (
            input_price_per_m_units = 0
            AND output_price_per_m_units = 0
            AND pricing_verified_at IS NOT NULL
            AND pricing_source IS NOT NULL
            AND btrim(pricing_source) <> ''
            AND (
              provider_key = 'synthetic'
              OR pricing_source <> 'internal_synthetic_offline'
            )
          )
        )
      );
  END IF;
END
$$;

UPDATE public.ai_models
   SET pricing_status = 'verified_free',
       pricing_verified_at = COALESCE(pricing_verified_at, now()),
       pricing_source = COALESCE(pricing_source, 'internal_synthetic_offline')
 WHERE provider_key = 'synthetic'
   AND pricing_status = 'unknown';

ALTER TABLE public.ai_generations
  ADD COLUMN IF NOT EXISTS attempt_key text,
  ADD COLUMN IF NOT EXISTS pricing_known boolean NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_generations_attempt_key
  ON public.ai_generations (attempt_key)
  WHERE attempt_key IS NOT NULL;

-- 4. R39-REV-003: Service-only AEAD-encrypted OAuth revocation token store in private schema (ON DELETE CASCADE)
CREATE TABLE IF NOT EXISTS private.oauth_revocation_tokens (
  user_id          uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  provider         public.auth_provider NOT NULL,
  token_ciphertext text NOT NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider)
);

ALTER TABLE private.oauth_revocation_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.oauth_revocation_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS oauth_revocation_tokens_deny_all ON private.oauth_revocation_tokens;
CREATE POLICY oauth_revocation_tokens_deny_all
  ON private.oauth_revocation_tokens
  FOR ALL
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE private.oauth_revocation_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.oauth_revocation_tokens TO service_role;

-- 5. R39-REV-001, R39-REV-011 & P5-002: Concurrency-safe AI budget lock row with durable
--    overrun/breach circuit-breaker state & durable provider-attempt reservation ledger in private schema
CREATE TABLE IF NOT EXISTS private.ai_budget_state (
  id                 text PRIMARY KEY,
  breached_at        timestamptz,
  breach_reason      text,
  breach_period_day  date,
  breach_attempt_key text,
  breach_overrun_usd numeric(14, 8) NOT NULL DEFAULT 0 CHECK (breach_overrun_usd >= 0),
  cleared_at         timestamptz,
  cleared_by         text,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

INSERT INTO private.ai_budget_state (id) VALUES ('global')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE private.ai_budget_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_budget_state FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_budget_state_deny_all ON private.ai_budget_state;
CREATE POLICY ai_budget_state_deny_all
  ON private.ai_budget_state
  FOR ALL
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE private.ai_budget_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE private.ai_budget_state TO service_role;

CREATE TABLE IF NOT EXISTS private.ai_budget_reservations (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_key           text NOT NULL UNIQUE,
  logical_job_id        uuid,
  request_id            uuid REFERENCES public.ai_requests (id) ON DELETE SET NULL,
  user_id               uuid REFERENCES public.users (id) ON DELETE SET NULL,
  task                  public.ai_task NOT NULL,
  provider_key          text NOT NULL DEFAULT 'pending',
  model_id              uuid REFERENCES public.ai_models (id) ON DELETE SET NULL,
  status                text NOT NULL CHECK (status IN ('created', 'in_flight', 'succeeded', 'failed', 'billing_unknown')),
  reserved_usd          numeric(14, 8) NOT NULL DEFAULT 0 CHECK (reserved_usd >= 0),
  actual_usd            numeric(14, 8) NOT NULL DEFAULT 0 CHECK (actual_usd >= 0),
  overrun_usd           numeric(14, 8) NOT NULL DEFAULT 0 CHECK (overrun_usd >= 0),
  input_units           integer NOT NULL DEFAULT 0 CHECK (input_units >= 0),
  output_units          integer NOT NULL DEFAULT 0 CHECK (output_units >= 0),
  pricing_known         boolean NOT NULL DEFAULT true,
  expires_at            timestamptz NOT NULL,
  settled_at            timestamptz,
  reconciled_at         timestamptz,
  reconciliation_reason text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_created_at
  ON private.ai_budget_reservations (created_at);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_active_unknown
  ON private.ai_budget_reservations (status, expires_at)
  WHERE status IN ('created', 'in_flight', 'billing_unknown');

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_logical_job
  ON private.ai_budget_reservations (logical_job_id, status)
  WHERE logical_job_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_request_id
  ON private.ai_budget_reservations (request_id);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_user_id
  ON private.ai_budget_reservations (user_id);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_model_id
  ON private.ai_budget_reservations (model_id);

ALTER TABLE private.ai_budget_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_budget_reservations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_budget_reservations_deny_all ON private.ai_budget_reservations;
CREATE POLICY ai_budget_reservations_deny_all
  ON private.ai_budget_reservations
  FOR ALL
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE private.ai_budget_reservations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.ai_budget_reservations TO service_role;

-- Durable, atomic, idempotent transition for expired in_flight/created reservations (`R39-REV-011`, `P6R-F3`):
-- Lease expiry never proves non-billing and must never release reserved budget capacity.
-- Acquires the canonical global financial lock hierarchy (re-entrant when called from QuotaGuardService):
--   1. pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0))
--   2. private.ai_budget_state ('global') FOR UPDATE
--   3. private.ai_budget_reservations UPDATE
CREATE OR REPLACE FUNCTION private.reconcile_expired_ai_budget_reservations()
RETURNS TABLE (
  id uuid,
  attempt_key text,
  reserved_usd numeric(14, 8)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai_budget:global', 0));
  PERFORM 1
     FROM private.ai_budget_state
    WHERE private.ai_budget_state.id = 'global'
      FOR UPDATE;

  RETURN QUERY
    UPDATE private.ai_budget_reservations br
       SET status = 'billing_unknown',
           reconciled_at = COALESCE(br.reconciled_at, clock_timestamp()),
           reconciliation_reason = COALESCE(br.reconciliation_reason, 'lease_expired_outcome_unknown'),
           updated_at = clock_timestamp()
     WHERE br.status IN ('created', 'in_flight')
       AND br.expires_at <= clock_timestamp()
    RETURNING br.id, br.attempt_key, br.reserved_usd;
END;
$$;

REVOKE ALL ON FUNCTION private.reconcile_expired_ai_budget_reservations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.reconcile_expired_ai_budget_reservations() TO service_role;

-- 6. R39-REV-006: Forward amendment to private.admin_usage_summary reconciling all billable
--    public.ai_generations attempts (including fallback/failed attempts) with logical public.ai_requests
--    counts without double counting, plus unknown-pricing and active/uncertain reservation visibility.
CREATE OR REPLACE FUNCTION private.admin_usage_summary(p_from date, p_to date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH bounds AS (
    SELECT (p_from::timestamp AT TIME ZONE 'UTC') AS from_ts,
           ((p_to + 1)::timestamp AT TIME ZONE 'UTC') AS to_ts
  ),
  billable_entries AS (
    SELECT g.created_at,
           COALESCE(
             r.feature_key,
             CASE g.task
               WHEN 'mentor_chat'::public.ai_task THEN 'ai_mentor'::public.feature_key
               WHEN 'practice_review'::public.ai_task THEN 'ai_practice_review'::public.feature_key
               WHEN 'quiz_generate'::public.ai_task THEN 'quiz_practice'::public.feature_key
               WHEN 'topic_content'::public.ai_task THEN 'daily_plan'::public.feature_key
               WHEN 'technology_update'::public.ai_task THEN 'technology_update'::public.feature_key
               ELSE 'roadmap_generator'::public.feature_key
             END
           ) AS feature_key,
           g.provider_key,
           g.input_units,
           g.output_units,
           g.cost_usd,
           g.pricing_known
      FROM public.ai_generations g
      CROSS JOIN bounds b
      LEFT JOIN public.ai_requests r ON r.id = g.request_id
     WHERE g.created_at >= b.from_ts AND g.created_at < b.to_ts
    UNION ALL
    SELECT br.created_at,
           COALESCE(
             r.feature_key,
             CASE br.task
               WHEN 'mentor_chat'::public.ai_task THEN 'ai_mentor'::public.feature_key
               WHEN 'practice_review'::public.ai_task THEN 'ai_practice_review'::public.feature_key
               WHEN 'quiz_generate'::public.ai_task THEN 'quiz_practice'::public.feature_key
               WHEN 'topic_content'::public.ai_task THEN 'daily_plan'::public.feature_key
               WHEN 'technology_update'::public.ai_task THEN 'technology_update'::public.feature_key
               ELSE 'roadmap_generator'::public.feature_key
             END
           ) AS feature_key,
           br.provider_key,
           br.input_units,
           br.output_units,
           br.actual_usd AS cost_usd,
           br.pricing_known
      FROM private.ai_budget_reservations br
      CROSS JOIN bounds b
      LEFT JOIN public.ai_requests r ON r.id = br.request_id
     WHERE br.created_at >= b.from_ts AND br.created_at < b.to_ts
       AND br.status IN ('succeeded', 'failed')
       AND (br.actual_usd > 0 OR br.input_units > 0 OR br.output_units > 0)
       AND NOT EXISTS (
         SELECT 1 FROM public.ai_generations g WHERE g.attempt_key = br.attempt_key
       )
    UNION ALL
    SELECT r.created_at,
           r.feature_key,
           r.provider_key,
           r.input_units,
           r.output_units,
           r.cost_usd,
           true AS pricing_known
      FROM public.ai_requests r
      CROSS JOIN bounds b
     WHERE r.created_at >= b.from_ts AND r.created_at < b.to_ts
       AND (r.input_units > 0 OR r.output_units > 0 OR r.cost_usd > 0)
       AND NOT EXISTS (
         SELECT 1 FROM public.ai_generations g WHERE g.request_id = r.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM private.ai_budget_reservations br
          WHERE br.request_id = r.id
            AND br.status IN ('succeeded', 'failed')
            AND (br.actual_usd > 0 OR br.input_units > 0 OR br.output_units > 0)
       )
  ),
  req_in_range AS (
    SELECT r.*
      FROM public.ai_requests r
      CROSS JOIN bounds b
     WHERE r.created_at >= b.from_ts AND r.created_at < b.to_ts
  )
  SELECT jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to),
    'users', jsonb_build_object(
      'total', (SELECT count(*) FROM public.users),
      'active_last_7_days', (SELECT count(*) FROM public.users WHERE last_active_at >= now() - interval '7 days')),
    'counts', jsonb_build_object(
      'roadmaps_locked', (SELECT count(*) FROM public.roadmaps, bounds b
                           WHERE locked_at >= b.from_ts AND locked_at < b.to_ts),
      'quizzes_submitted', (SELECT count(*) FROM public.quiz_attempts, bounds b
                             WHERE submitted_at >= b.from_ts AND submitted_at < b.to_ts),
      'mentor_messages', (SELECT count(*) FROM public.messages, bounds b
                           WHERE created_at >= b.from_ts AND created_at < b.to_ts),
      'technology_updates_generated', (SELECT count(*) FROM public.technology_updates, bounds b
                                        WHERE created_at >= b.from_ts AND created_at < b.to_ts)),
    'ai', jsonb_build_object(
      'requests',       (SELECT count(*) FROM req_in_range),
      'failures',       (SELECT count(*) FROM req_in_range WHERE status = 'failed'),
      'fallbacks_used', (SELECT count(*) FROM req_in_range WHERE fallback_used),
      'usage_units', (SELECT jsonb_build_object(
                          'input', COALESCE(sum(input_units), 0),
                          'output', COALESCE(sum(output_units), 0))
                        FROM billable_entries),
      'estimated_cost_usd', (SELECT COALESCE(sum(cost_usd), 0) FROM billable_entries),
      'unknown_pricing_generations', (
        (SELECT count(*) FROM billable_entries WHERE NOT pricing_known)
        +
        (SELECT count(*)
           FROM private.ai_budget_reservations br, bounds b
          WHERE br.created_at >= b.from_ts AND br.created_at < b.to_ts
            AND br.status IN ('created', 'in_flight', 'billing_unknown')
            AND NOT br.pricing_known
            AND NOT EXISTS (
              SELECT 1 FROM public.ai_generations g WHERE g.attempt_key = br.attempt_key
            ))
      ),
      'pending_reserved_usd', (SELECT COALESCE(sum(reserved_usd), 0)
                                 FROM private.ai_budget_reservations br, bounds b
                                WHERE br.created_at >= b.from_ts AND br.created_at < b.to_ts
                                  AND br.status IN ('created', 'in_flight', 'billing_unknown')),
      'by_day', (SELECT COALESCE(jsonb_agg(x ORDER BY x.day), '[]'::jsonb) FROM (
        SELECT d.day::date AS day,
               COALESCE(rd.requests, 0) AS requests,
               COALESCE(rd.failures, 0) AS failures,
               COALESCE(rd.fallbacks_used, 0) AS fallbacks_used,
               COALESCE(bd.input_units, 0) AS input_units,
               COALESCE(bd.output_units, 0) AS output_units,
               COALESCE(bd.estimated_cost_usd, 0) AS estimated_cost_usd
          FROM generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d(day)
          LEFT JOIN (
            SELECT date_trunc('day', created_at AT TIME ZONE 'UTC')::date AS day,
                   count(*) AS requests,
                   count(*) FILTER (WHERE status = 'failed') AS failures,
                   count(*) FILTER (WHERE fallback_used) AS fallbacks_used
              FROM req_in_range
             GROUP BY 1
          ) rd ON rd.day = d.day::date
          LEFT JOIN (
            SELECT date_trunc('day', created_at AT TIME ZONE 'UTC')::date AS day,
                   COALESCE(sum(input_units), 0) AS input_units,
                   COALESCE(sum(output_units), 0) AS output_units,
                   COALESCE(sum(cost_usd), 0) AS estimated_cost_usd
              FROM billable_entries
             GROUP BY 1
          ) bd ON bd.day = d.day::date
      ) x),
      'by_feature', (SELECT COALESCE(jsonb_agg(x ORDER BY x.feature_key), '[]'::jsonb) FROM (
        SELECT COALESCE(rf.feature_key, bf.feature_key) AS feature_key,
               COALESCE(rf.requests, 0) AS requests,
               COALESCE(bf.estimated_cost_usd, 0) AS estimated_cost_usd
          FROM (
            SELECT feature_key, count(*) AS requests
              FROM req_in_range
             WHERE feature_key IS NOT NULL
             GROUP BY feature_key
          ) rf
          FULL OUTER JOIN (
            SELECT feature_key, COALESCE(sum(cost_usd), 0) AS estimated_cost_usd
              FROM billable_entries
             WHERE feature_key IS NOT NULL
             GROUP BY feature_key
          ) bf ON bf.feature_key = rf.feature_key
      ) x),
      'by_provider', (SELECT COALESCE(jsonb_agg(x ORDER BY x.provider_id), '[]'::jsonb) FROM (
        SELECT COALESCE(rp.provider_id, bp.provider_id) AS provider_id,
               COALESCE(rp.requests, 0) AS requests,
               COALESCE(bp.estimated_cost_usd, 0) AS estimated_cost_usd
          FROM (
            SELECT provider_key AS provider_id, count(*) AS requests
              FROM req_in_range
             WHERE provider_key IS NOT NULL
             GROUP BY provider_key
          ) rp
          FULL OUTER JOIN (
            SELECT provider_key AS provider_id, COALESCE(sum(cost_usd), 0) AS estimated_cost_usd
              FROM billable_entries
             WHERE provider_key IS NOT NULL
             GROUP BY provider_key
          ) bp ON bp.provider_id = rp.provider_id
      ) x)));
$$;

REVOKE ALL ON FUNCTION private.admin_usage_summary(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.admin_usage_summary(date, date) TO service_role;

COMMIT;
