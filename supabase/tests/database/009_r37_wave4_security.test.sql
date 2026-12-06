-- supabase/tests/database/009_r37_wave4_security.test.sql
-- R37-028 / R37-031: Additive pgTAP security coverage for migrations 022-029.
-- Preserves frozen baseline suites 001-008 byte-identical and executes fully inside a rolled-back transaction.
BEGIN;
SELECT plan(26);

-- 1. Privilege boundaries on private.approved_auth_sessions (migrations 022-024)
SELECT ok(NOT has_table_privilege('anon', 'private.approved_auth_sessions', 'SELECT'),
  'anon has no SELECT on private.approved_auth_sessions');
SELECT ok(NOT has_table_privilege('authenticated', 'private.approved_auth_sessions', 'SELECT'),
  'authenticated has no SELECT on private.approved_auth_sessions');
SELECT ok(has_table_privilege('service_role', 'private.approved_auth_sessions', 'SELECT')
      AND has_table_privilege('service_role', 'private.approved_auth_sessions', 'UPDATE')
      AND has_table_privilege('service_role', 'private.approved_auth_sessions', 'DELETE')
      AND NOT has_table_privilege('service_role', 'private.approved_auth_sessions', 'INSERT'),
  'service_role has SELECT/UPDATE/DELETE (and no direct INSERT) on private.approved_auth_sessions');

-- 2. Function execution grants (migrations 022, 024, 029)
SELECT ok(NOT has_function_privilege('authenticated', 'private.approve_auth_session(uuid, uuid, text)', 'EXECUTE')
      AND has_function_privilege('service_role', 'private.approve_auth_session(uuid, uuid, text)', 'EXECUTE'),
  'private.approve_auth_session is restricted to service_role');
SELECT ok(NOT has_function_privilege('authenticated', 'private.has_approved_session(uuid, uuid)', 'EXECUTE')
      AND has_function_privilege('service_role', 'private.has_approved_session(uuid, uuid)', 'EXECUTE'),
  'private.has_approved_session(uuid, uuid) is restricted to service_role');
SELECT ok(NOT has_function_privilege('anon', 'private.effective_feature_access(uuid, public.feature_key)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'private.effective_feature_access(uuid, public.feature_key)', 'EXECUTE')
      AND has_function_privilege('service_role', 'private.effective_feature_access(uuid, public.feature_key)', 'EXECUTE'),
  'private.effective_feature_access grants preserved for authenticated and service_role only');
SELECT ok(NOT has_function_privilege('anon', 'private.is_admin()', 'EXECUTE')
      AND has_function_privilege('authenticated', 'private.is_admin()', 'EXECUTE')
      AND has_function_privilege('service_role', 'private.is_admin()', 'EXECUTE'),
  'private.is_admin() grants preserved for authenticated and service_role only');
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private' AND p.proname = 'is_admin') LIKE '%platform_admin%',
  'private.is_admin() explicitly enforces role = platform_admin (R37-031)'
);

-- 3. Seed isolated synthetic identities (unique 99990000-* UUIDs; rolled back cleanly)
INSERT INTO auth.users (id, email) VALUES
  ('99990000-0000-4000-8000-000000000001', 'w4-alice@test.local'),
  ('99990000-0000-4000-8000-000000000002', 'w4-bob@test.local'),
  ('99990000-0000-4000-8000-000000000003', 'w4-unverified@test.local'),
  ('99990000-0000-4000-8000-000000000004', 'w4-admin@test.local');

INSERT INTO public.users (id, email, status, verified_contact) VALUES
  ('99990000-0000-4000-8000-000000000001', 'w4-alice@test.local', 'active', true),
  ('99990000-0000-4000-8000-000000000002', 'w4-bob@test.local', 'active', true),
  ('99990000-0000-4000-8000-000000000003', 'w4-unverified@test.local', 'active', false),
  ('99990000-0000-4000-8000-000000000004', 'w4-admin@test.local', 'active', true);

INSERT INTO public.user_auth_providers (user_id, provider, provider_subject, contact_value, verified_at, is_primary) VALUES
  ('99990000-0000-4000-8000-000000000001', 'email', 'w4-alice-sub', 'w4-alice@test.local', now(), true),
  ('99990000-0000-4000-8000-000000000002', 'email', 'w4-bob-sub', 'w4-bob@test.local', now(), true),
  ('99990000-0000-4000-8000-000000000004', 'email', 'w4-admin-sub', 'w4-admin@test.local', now(), true);

INSERT INTO public.admin_users (user_id, role) VALUES
  ('99990000-0000-4000-8000-000000000004', 'platform_admin');

INSERT INTO auth.sessions (id, user_id) VALUES
  ('99991000-0000-4000-8000-000000000001', '99990000-0000-4000-8000-000000000001'),
  ('99991000-0000-4000-8000-000000000002', '99990000-0000-4000-8000-000000000001'),
  ('99991000-0000-4000-8000-000000000003', '99990000-0000-4000-8000-000000000003');

INSERT INTO public.career_goals (user_id, goal_text) VALUES
  ('99990000-0000-4000-8000-000000000001', 'Wave 4 Alice Goal'),
  ('99990000-0000-4000-8000-000000000002', 'Wave 4 Bob Goal');

-- 4. Session approval gate and revocation behavior (migrations 022-024)
SELECT is(
  private.approve_auth_session(
    '99990000-0000-4000-8000-000000000003',
    '99991000-0000-4000-8000-000000000003',
    'email_verification'
  ),
  false,
  'approve_auth_session rejects unverified user'
);

SELECT is(
  private.approve_auth_session(
    '99990000-0000-4000-8000-000000000001',
    '99991000-0000-4000-8000-000000000001',
    'password_login'
  ),
  true,
  'approve_auth_session approves verified user with live session'
);

SELECT is(
  private.has_approved_session(
    '99990000-0000-4000-8000-000000000001',
    '99991000-0000-4000-8000-000000000001'
  ),
  true,
  'has_approved_session returns true for active approved session'
);

-- Unapproved session 0002 must be denied by RLS under authenticated role
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object(
    'sub', '99990000-0000-4000-8000-000000000001',
    'role', 'authenticated',
    'session_id', '99991000-0000-4000-8000-000000000002'
  )::text, true);

SELECT is((SELECT count(*)::int FROM public.career_goals), 0,
  'Unapproved live session is denied career_goals access by RLS (migration 022/023)');

-- Approved session 0001 sees own row only (cross-user isolation)
SELECT set_config('request.jwt.claims',
  json_build_object(
    'sub', '99990000-0000-4000-8000-000000000001',
    'role', 'authenticated',
    'session_id', '99991000-0000-4000-8000-000000000001'
  )::text, true);

SELECT is((SELECT count(*)::int FROM public.career_goals WHERE user_id = '99990000-0000-4000-8000-000000000001'), 1,
  'Approved session sees own career_goals');
SELECT is((SELECT count(*)::int FROM public.career_goals WHERE user_id = '99990000-0000-4000-8000-000000000002'), 0,
  'Approved session cannot see Bob career_goals');

-- 5. R37-031: private.effective_feature_access caller identity enforcement
SELECT is(
  private.effective_feature_access('99990000-0000-4000-8000-000000000001', 'ai_mentor'),
  true,
  'Authenticated Alice can query her own effective_feature_access'
);
SELECT is(
  private.effective_feature_access('99990000-0000-4000-8000-000000000002', 'ai_mentor'),
  false,
  'Authenticated Alice is denied cross-user effective_feature_access for Bob (R37-031)'
);

-- Unauthenticated (NULL sub) under authenticated role returns false
SELECT set_config('request.jwt.claims', '{}', true);
SELECT is(
  private.effective_feature_access('99990000-0000-4000-8000-000000000001', 'ai_mentor'),
  false,
  'effective_feature_access returns false when auth.uid() is NULL under authenticated role'
);

-- 6. R37-031: private.is_admin() checks active platform_admin role
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '99990000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
SELECT is(private.is_admin(), false, 'Non-admin Alice is denied by private.is_admin()');

SELECT set_config('request.jwt.claims',
  json_build_object('sub', '99990000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
SELECT is(private.is_admin(), true, 'Active platform_admin passes private.is_admin()');

-- 7. Legitimate service_role retains cross-user effective_feature_access & session revocation works
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT is(
  private.effective_feature_access('99990000-0000-4000-8000-000000000002', 'ai_mentor'),
  true,
  'service_role can evaluate effective_feature_access for any target user'
);

UPDATE private.approved_auth_sessions
   SET revoked_at = clock_timestamp(), updated_at = clock_timestamp()
 WHERE session_id = '99991000-0000-4000-8000-000000000001';

SELECT is(
  private.has_approved_session(
    '99990000-0000-4000-8000-000000000001',
    '99991000-0000-4000-8000-000000000001'
  ),
  false,
  'Revoked session immediately fails has_approved_session (migration 024)'
);

SELECT is(
  private.approve_auth_session(
    '99990000-0000-4000-8000-000000000001',
    '99991000-0000-4000-8000-000000000001',
    'password_login'
  ),
  false,
  'approve_auth_session refuses to re-approve a revoked session (migration 024)'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object(
    'sub', '99990000-0000-4000-8000-000000000001',
    'role', 'authenticated',
    'session_id', '99991000-0000-4000-8000-000000000001'
  )::text, true);

SELECT is((SELECT count(*)::int FROM public.career_goals), 0,
  'Revoked session is immediately denied career_goals access by RLS (migration 024)');

-- 8. Migrations 025-027 baseline seed invariants
RESET ROLE;
SELECT ok((SELECT count(*) FROM public.skills WHERE status = 'approved') >= 40,
  'Migration 025 skills catalog seed present (>= 40 approved skills)');
SELECT ok((SELECT count(*) FROM public.prompt_versions WHERE is_active = true) >= 9,
  'Migration 026 active AI prompt versions present (>= 9 active prompts)');
SELECT ok((SELECT count(*) FROM public.ai_models WHERE is_active = true AND real_user_data_approved = true) >= 1,
  'Migration 027 real-user approved active AI model present');

SELECT * FROM finish();
ROLLBACK;
