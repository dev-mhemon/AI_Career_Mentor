-- supabase/tests/database/010_r39_zero_cost_remediation.test.sql
-- R39 Wave 1 (R38-DB-001, R38-DB-002) & Wave 2 DB support (R38-AI-003):
-- Additive pgTAP regression suite for migration 030. Preserves 001-009 untouched.
BEGIN;
SELECT plan(40);

-- 1. R38-DB-001: Database TEMP privilege revoked from PUBLIC, anon, authenticated; preserved for service_role
SELECT ok(NOT has_database_privilege('public', current_database(), 'TEMP'),
  'PUBLIC does not hold TEMP privilege on current database (R38-DB-001)');
SELECT ok(NOT has_database_privilege('anon', current_database(), 'TEMP'),
  'anon does not hold TEMP privilege on current database (R38-DB-001)');
SELECT ok(NOT has_database_privilege('authenticated', current_database(), 'TEMP'),
  'authenticated does not hold TEMP privilege on current database (R38-DB-001)');
SELECT ok(has_database_privilege('service_role', current_database(), 'TEMP'),
  'service_role retains TEMP privilege on current database');

-- 2. R38-DB-001: Direct SQL exploit attempt as authenticated MUST fail with 42501
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$CREATE TEMP TABLE __r39_temp_exploit__ (x int)$$,
  '42501',
  NULL,
  'authenticated role cannot create temp tables in direct SQL (R38-DB-001)'
);
RESET ROLE;

-- 3. R38-DB-001: private.has_approved_session(uuid) source enforces superuser/owner check on __tcache__
--    and preserves approved session checks + rejects unapproved sessions
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private' AND p.proname = 'has_approved_session'
      AND pg_get_function_identity_arguments(p.oid) = 'p_user_id uuid') LIKE '%relowner%',
  'private.has_approved_session(uuid) restricts __tcache__ fallback by relation owner (R38-DB-001)'
);

INSERT INTO auth.users (id, email) VALUES
  ('99990000-0000-4000-8000-000000000030', 'r39-user@test.local');
INSERT INTO public.users (id, email, status, verified_contact) VALUES
  ('99990000-0000-4000-8000-000000000030', 'r39-user@test.local', 'active', true);
INSERT INTO public.user_auth_providers (user_id, provider, provider_subject, contact_value, verified_at, is_primary) VALUES
  ('99990000-0000-4000-8000-000000000030', 'email', 'r39-user-sub', 'r39-user@test.local', now(), true);
INSERT INTO auth.sessions (id, user_id) VALUES
  ('99991000-0000-4000-8000-000000000030', '99990000-0000-4000-8000-000000000030'),
  ('99991000-0000-4000-8000-000000000031', '99990000-0000-4000-8000-000000000030');

SELECT is(
  private.approve_auth_session(
    '99990000-0000-4000-8000-000000000030',
    '99991000-0000-4000-8000-000000000030',
    'password_login'
  ),
  true,
  'Legitimate verified user session approval works after migration 030'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object(
    'sub', '99990000-0000-4000-8000-000000000030',
    'role', 'authenticated',
    'session_id', '99991000-0000-4000-8000-000000000030'
  )::text, true);
SELECT is(
  private.has_approved_session('99990000-0000-4000-8000-000000000030'),
  true,
  'Approved session passes private.has_approved_session after migration 030'
);

SELECT set_config('request.jwt.claims',
  json_build_object(
    'sub', '99990000-0000-4000-8000-000000000030',
    'role', 'authenticated',
    'session_id', '99991000-0000-4000-8000-000000000031'
  )::text, true);
SELECT is(
  private.has_approved_session('99990000-0000-4000-8000-000000000030'),
  false,
  'Unapproved session is rejected by private.has_approved_session after migration 030'
);
RESET ROLE;

-- 4. R38-DB-002: Exact C06 §20 per-table autovacuum reloptions & database idle_in_transaction_session_timeout
SELECT ok(
  (SELECT reloptions FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'ai_requests')
  @> ARRAY['autovacuum_vacuum_scale_factor=0.02', 'autovacuum_analyze_scale_factor=0.01'],
  'public.ai_requests has exact C06 §20 autovacuum overrides (0.02 / 0.01)'
);
SELECT ok(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('messages', 'quiz_answers', 'ai_context_records')
      AND c.reloptions @> ARRAY['autovacuum_vacuum_scale_factor=0.05', 'autovacuum_analyze_scale_factor=0.02']) = 3,
  'public.messages, quiz_answers, and ai_context_records have exact C06 §20 autovacuum overrides (0.05 / 0.02)'
);
SELECT ok(
  EXISTS (
    SELECT 1
      FROM pg_db_role_setting s
      JOIN pg_database d ON d.oid = s.setdatabase
     WHERE d.datname = current_database()
       AND s.setrole = 0
       AND EXISTS (
         SELECT 1 FROM unnest(s.setconfig) cfg
          WHERE cfg LIKE 'idle_in_transaction_session_timeout=%'
       )
  ),
  'Database configures bounded idle_in_transaction_session_timeout (R38-DB-002)'
);

-- 5. R38-AI-003 support: attempt_key uniqueness and pricing_known metadata on public.ai_generations
SELECT ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ai_generations'
       AND column_name = 'attempt_key'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ai_generations'
       AND column_name = 'pricing_known'
  ),
  'public.ai_generations includes attempt_key and pricing_known columns (R38-AI-003)'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = 'ai_generations'
       AND indexname = 'uq_ai_generations_attempt_key'
  ),
  'public.ai_generations has uq_ai_generations_attempt_key partial unique index (R38-AI-003)'
);

-- 6. R39-REV-003: private.oauth_revocation_tokens is service-only (RLS deny-all) and cascades on user delete
SELECT ok(
  NOT has_table_privilege('authenticated', 'private.oauth_revocation_tokens', 'SELECT')
  AND NOT has_table_privilege('anon', 'private.oauth_revocation_tokens', 'SELECT')
  AND has_table_privilege('service_role', 'private.oauth_revocation_tokens', 'SELECT'),
  'private.oauth_revocation_tokens is restricted exclusively to service_role (R39-REV-003)'
);

-- 7. R39-REV-001 & R39-REV-011: private.ai_budget_state and private.ai_budget_reservations exist, are service-only, and enforce constraints
SELECT ok(
  EXISTS (SELECT 1 FROM private.ai_budget_state WHERE id = 'global')
  AND NOT has_table_privilege('authenticated', 'private.ai_budget_state', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'private.ai_budget_reservations', 'SELECT')
  AND has_table_privilege('service_role', 'private.ai_budget_reservations', 'INSERT'),
  'ai_budget_state and ai_budget_reservations are seeded and service-only in private schema (R39-REV-001)'
);

SELECT throws_ok(
  $$INSERT INTO private.ai_budget_reservations (attempt_key, task, status, expires_at)
    VALUES ('rev-bad-status', 'roadmap_generate', 'invalid_state', now() + interval '5 minutes')$$,
  '23514',
  NULL,
  'ai_budget_reservations rejects invalid lifecycle status (R39-REV-011)'
);

INSERT INTO private.ai_budget_reservations (attempt_key, task, provider_key, status, reserved_usd, pricing_known, expires_at)
VALUES ('rev-uniq-attempt-1', 'roadmap_generate', 'google', 'in_flight', 0.25000000, true, now() + interval '5 minutes');

SELECT throws_ok(
  $$INSERT INTO private.ai_budget_reservations (attempt_key, task, provider_key, status, reserved_usd, pricing_known, expires_at)
    VALUES ('rev-uniq-attempt-1', 'roadmap_generate', 'google', 'in_flight', 0.25000000, true, now() + interval '5 minutes')$$,
  '23505',
  NULL,
  'ai_budget_reservations enforces unique attempt_key idempotency (R39-REV-011)'
);

-- 8. R39-REV-006: private.admin_usage_summary reconciles multi-attempt fallback generations without double counting
INSERT INTO public.ai_models (id, provider_key, model_identifier, display_name, input_price_per_m_units, output_price_per_m_units, is_active)
VALUES
  ('99990000-0000-4000-8000-0000000000a1', 'openai', 'rev-primary-test', 'Rev Primary', 10.000000, 20.000000, true),
  ('99990000-0000-4000-8000-0000000000a2', 'google', 'rev-fallback-test', 'Rev Fallback', 1.000000, 2.000000, true)
ON CONFLICT DO NOTHING;

INSERT INTO public.ai_requests (id, user_id, task, feature_key, provider_key, model_id, status, fallback_used, input_units, output_units, created_at, finished_at)
VALUES (
  '99990000-0000-4000-8000-0000000000b1',
  '99990000-0000-4000-8000-000000000030',
  'roadmap_generate',
  'roadmap_generator',
  'google',
  '99990000-0000-4000-8000-0000000000a2',
  'succeeded',
  true,
  100000,
  50000,
  '2099-01-15T12:00:00Z',
  '2099-01-15T12:00:01Z'
);

-- Candidate 0 failed validation on openai (cost = 0.1*10 + 0.05*20 = $2.00)
INSERT INTO public.ai_generations (request_id, task, provider_key, model_id, validation_status, fallback_used, language, input_units, output_units, latency_ms, output_hash, attempt_key, pricing_known, created_at)
VALUES (
  '99990000-0000-4000-8000-0000000000b1',
  'roadmap_generate',
  'openai',
  '99990000-0000-4000-8000-0000000000a1',
  'failed',
  false,
  'en',
  100000,
  50000,
  400,
  'hash-c0',
  '99990000-0000-4000-8000-0000000000b1:c0:failed',
  true,
  '2099-01-15T12:00:00Z'
);

-- Candidate 1 succeeded on google (cost = 0.1*1 + 0.05*2 = $0.20)
INSERT INTO public.ai_generations (request_id, task, provider_key, model_id, validation_status, fallback_used, language, input_units, output_units, latency_ms, output_hash, attempt_key, pricing_known, created_at)
VALUES (
  '99990000-0000-4000-8000-0000000000b1',
  'roadmap_generate',
  'google',
  '99990000-0000-4000-8000-0000000000a2',
  'passed',
  true,
  'en',
  100000,
  50000,
  300,
  'hash-c1',
  '99990000-0000-4000-8000-0000000000b1:c1:passed',
  true,
  '2099-01-15T12:00:01Z'
);

-- Unpriced generation row (pricing_known = false)
INSERT INTO public.ai_generations (request_id, task, provider_key, model_id, validation_status, fallback_used, language, input_units, output_units, latency_ms, output_hash, attempt_key, pricing_known, created_at)
VALUES (
  NULL,
  'mentor_chat',
  'google',
  NULL,
  'passed',
  false,
  'en',
  500,
  500,
  200,
  'hash-unpriced',
  'rev-unpriced-gen-1',
  false,
  '2099-01-15T12:05:00Z'
);

SELECT is(
  ((private.admin_usage_summary('2099-01-15'::date, '2099-01-15'::date) -> 'ai') ->> 'requests')::int,
  1,
  'admin_usage_summary counts 1 logical request without double-counting generations (R39-REV-006)'
);

SELECT is(
  ((private.admin_usage_summary('2099-01-15'::date, '2099-01-15'::date) -> 'ai') ->> 'estimated_cost_usd')::numeric(14,8),
  2.20000000::numeric(14,8),
  'admin_usage_summary reconciles failed primary + winning fallback generation costs ($2.00 + $0.20 = $2.20) (R39-REV-006)'
);

SELECT is(
  ((private.admin_usage_summary('2099-01-15'::date, '2099-01-15'::date) -> 'ai') ->> 'unknown_pricing_generations')::int,
  1,
  'admin_usage_summary surfaces unknown_pricing_generations count explicitly (R39-REV-001/006)'
);

SELECT ok(
  jsonb_array_length((private.admin_usage_summary('2099-01-15'::date, '2099-01-15'::date) -> 'ai') -> 'by_provider') = 2,
  'admin_usage_summary by_provider includes both failed primary provider and winning fallback provider (R39-REV-006)'
);

-- 9. R39-REV-001: Crash-orphaned settled reservation without ai_generations row is counted once; matching ai_generations prevents double counting
INSERT INTO private.ai_budget_reservations (attempt_key, request_id, user_id, task, provider_key, model_id, status, reserved_usd, actual_usd, input_units, output_units, pricing_known, expires_at, settled_at, created_at)
VALUES
  ('99990000-0000-4000-8000-0000000000b1:c1:passed', '99990000-0000-4000-8000-0000000000b1', '99990000-0000-4000-8000-000000000030', 'roadmap_generate', 'google', '99990000-0000-4000-8000-0000000000a2', 'succeeded', 0.50000000, 0.20000000, 100000, 50000, true, '2099-01-15T12:10:00Z', '2099-01-15T12:00:01Z', '2099-01-15T12:00:01Z'),
  ('99990000-0000-4000-8000-0000000000b1:c2:crash-orphan', NULL, '99990000-0000-4000-8000-000000000030', 'roadmap_generate', 'google', '99990000-0000-4000-8000-0000000000a2', 'succeeded', 0.50000000, 0.35000000, 20000, 10000, true, '2099-01-15T12:10:00Z', '2099-01-15T12:02:00Z', '2099-01-15T12:02:00Z');

SELECT is(
  ((private.admin_usage_summary('2099-01-15'::date, '2099-01-15'::date) -> 'ai') ->> 'estimated_cost_usd')::numeric(14,8),
  2.55000000::numeric(14,8),
  'admin_usage_summary includes crash-orphaned settled reservation ($0.35) without double-counting matched generation ($2.20 + $0.35 = $2.55) (R39-REV-001)'
);

SELECT is(
  (SELECT count(*)::int FROM private.ai_budget_reservations WHERE attempt_key = '99990000-0000-4000-8000-0000000000b1:c2:crash-orphan' AND status = 'succeeded'),
  1,
  'Crash-orphaned settled reservation row persists durably for financial reconciliation (R39-REV-001)'
);

-- 10. R39-REV-011 & R39-REV-001 Pass-3: Expired in_flight reservations NEVER vanish from accounting,
--     and private.reconcile_expired_ai_budget_reservations() transitions them atomically & idempotently to billing_unknown.
INSERT INTO private.ai_budget_reservations (
  attempt_key, logical_job_id, request_id, user_id, task, provider_key, model_id,
  status, reserved_usd, actual_usd, overrun_usd, pricing_known, expires_at, created_at
)
VALUES (
  '99990000-0000-4000-8000-0000000000b2:w1:c0:expired',
  '99990000-0000-4000-8000-0000000000b2',
  NULL,
  '99990000-0000-4000-8000-000000000030',
  'roadmap_generate',
  'google',
  '99990000-0000-4000-8000-0000000000a2',
  'in_flight',
  0.42000000,
  0,
  0,
  true,
  clock_timestamp() - interval '10 minutes',
  '2099-01-15T12:03:00Z'
);

SELECT is(
  ((private.admin_usage_summary('2099-01-15'::date, '2099-01-15'::date) -> 'ai') ->> 'pending_reserved_usd')::numeric(14,8),
  0.42000000::numeric(14,8),
  'Expired in_flight reservation remains counted in pending_reserved_usd even before reconciliation (R39-REV-011)'
);

SELECT is(
  (SELECT count(*)::int FROM private.reconcile_expired_ai_budget_reservations() WHERE attempt_key = '99990000-0000-4000-8000-0000000000b2:w1:c0:expired'),
  1,
  'reconcile_expired_ai_budget_reservations transitions expired in_flight row to billing_unknown atomically (R39-REV-011)'
);

SELECT is(
  (SELECT status || '|' || COALESCE(reconciliation_reason, '') FROM private.ai_budget_reservations WHERE attempt_key = '99990000-0000-4000-8000-0000000000b2:w1:c0:expired'),
  'billing_unknown|lease_expired_outcome_unknown',
  'Reconciled reservation preserves billing_unknown status and explicit reconciliation_reason (R39-REV-011)'
);

SELECT is(
  (SELECT count(*)::int FROM private.reconcile_expired_ai_budget_reservations() WHERE attempt_key = '99990000-0000-4000-8000-0000000000b2:w1:c0:expired'),
  0,
  'Repeated reconcile_expired_ai_budget_reservations call is idempotent and returns 0 rows (R39-REV-011)'
);

SELECT is(
  ((private.admin_usage_summary('2099-01-15'::date, '2099-01-15'::date) -> 'ai') ->> 'pending_reserved_usd')::numeric(14,8),
  0.42000000::numeric(14,8),
  'Reconciled billing_unknown reservation retains full $0.42 reserved_usd in pending_reserved_usd (R39-REV-001/011)'
);

-- 11. P4-002 & P5-004: Explicit pricing_status + provenance on public.ai_models (never auto-promote legacy nonzero models)
SELECT is(
  (SELECT count(*)::int FROM public.ai_models WHERE provider_key = 'synthetic' AND pricing_status = 'verified_free' AND pricing_source = 'internal_synthetic_offline' AND pricing_verified_at IS NOT NULL),
  (SELECT count(*)::int FROM public.ai_models WHERE provider_key = 'synthetic'),
  'Synthetic models are explicitly marked pricing_status=verified_free with provenance (P4-002/P5-004)'
);

SELECT is(
  (SELECT count(*)::int
     FROM public.ai_models
    WHERE provider_key = 'google'
      AND model_identifier IN ('gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite')
      AND pricing_status = 'verified'
      AND pricing_verified_at IS NOT NULL
      AND pricing_source IS NOT NULL
      AND btrim(pricing_source) <> ''),
  3,
  'Owner-verified Gemini models carry explicit pricing_status=verified with provenance (031/P5-004)'
);

SELECT is(
  (SELECT count(*)::int FROM public.ai_models WHERE id IN ('99990000-0000-4000-8000-0000000000a1', '99990000-0000-4000-8000-0000000000a2') AND pricing_status = 'unknown'),
  2,
  'Newly inserted models without explicit pricing_status default safely to unknown (P4-002/P5-004)'
);

SELECT throws_ok(
  $$UPDATE public.ai_models SET pricing_status = 'verified' WHERE id = '99990000-0000-4000-8000-0000000000a2'$$,
  '23514',
  NULL,
  'ck_ai_models_verified_pricing_provenance rejects marking a model verified without pricing_verified_at and pricing_source (P5-004)'
);

SELECT lives_ok(
  $$UPDATE public.ai_models SET pricing_status = 'verified', pricing_verified_at = now(), pricing_source = 'owner_verified_catalog_v1' WHERE id = '99990000-0000-4000-8000-0000000000a2'$$,
  'ck_ai_models_verified_pricing_provenance permits marking a positive-priced model verified with explicit provenance (P5-004)'
);

SELECT throws_ok(
  $$UPDATE public.ai_models SET input_price_per_m_units = 0, output_price_per_m_units = 0, pricing_status = 'verified_free', pricing_verified_at = NULL, pricing_source = NULL WHERE id = '99990000-0000-4000-8000-0000000000a1'$$,
  '23514',
  NULL,
  'ck_ai_models_verified_pricing_provenance rejects real provider verified_free without provenance (P6-F2)'
);

SELECT throws_ok(
  $$UPDATE public.ai_models SET input_price_per_m_units = 0, output_price_per_m_units = 0, pricing_status = 'verified_free', pricing_verified_at = now(), pricing_source = 'internal_synthetic_offline' WHERE id = '99990000-0000-4000-8000-0000000000a1'$$,
  '23514',
  NULL,
  'ck_ai_models_verified_pricing_provenance rejects real provider verified_free using synthetic-only provenance marker (P6-F2)'
);

SELECT lives_ok(
  $$UPDATE public.ai_models SET input_price_per_m_units = 0, output_price_per_m_units = 0, pricing_status = 'verified_free', pricing_verified_at = now(), pricing_source = 'https://openai.com/api/pricing' WHERE id = '99990000-0000-4000-8000-0000000000a1'$$,
  'ck_ai_models_verified_pricing_provenance permits real provider verified_free with 0/0 rates and explicit provenance (P6-F2)'
);

SELECT throws_ok(
  $$UPDATE public.ai_models SET real_user_data_approved = true WHERE provider_key = 'synthetic'$$,
  '23514',
  NULL,
  'ck_ai_models_verified_pricing_provenance forbids approving synthetic provider models for real user data (P6-F2)'
);

-- 12. P5-002: private.ai_budget_state carries durable overrun/breach circuit-breaker columns
SELECT ok(
  EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'private'
       AND table_name = 'ai_budget_state'
       AND column_name IN ('breached_at', 'breach_reason', 'breach_overrun_usd', 'cleared_at', 'cleared_by')
     HAVING count(*) = 5
  ),
  'private.ai_budget_state provides durable circuit-breaker breach and owner-clear columns (P5-002)'
);

-- 13. P6R-F3: private.reconcile_expired_ai_budget_reservations() enforces global financial lock hierarchy
SELECT ok(
  EXISTS (
    SELECT 1
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'private'
       AND p.proname = 'reconcile_expired_ai_budget_reservations'
       AND p.prosrc LIKE '%pg_advisory_xact_lock%'
       AND p.prosrc LIKE '%ai_budget:global%'
       AND p.prosrc LIKE '%private.ai_budget_state%'
       AND p.prosrc LIKE '%FOR UPDATE%'
  ),
  'private.reconcile_expired_ai_budget_reservations enforces global advisory lock -> ai_budget_state FOR UPDATE -> ai_budget_reservations lock hierarchy (P6R-F3)'
);

SELECT * FROM finish();
ROLLBACK;
