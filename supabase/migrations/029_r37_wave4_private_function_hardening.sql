-- supabase/migrations/029_r37_wave4_private_function_hardening.sql
-- R37-031: Forward-only defense-in-depth hardening for private.is_admin() and
-- private.effective_feature_access(uuid, public.feature_key) without modifying frozen 015_functions.sql.
BEGIN;

-- 1. Explicitly require role = 'platform_admin' in private.is_admin() so future lesser admin
--    roles can never inherit full platform_admin RLS privileges.
CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.admin_users au
      JOIN public.users u ON u.id = au.user_id
     WHERE au.user_id = (SELECT auth.uid())
       AND au.role = 'platform_admin'::public.admin_role
       AND u.status = 'active'
  );
$$;

-- 2. Enforce caller identity boundary in private.effective_feature_access(p_user_id, p_feature):
--    - Direct/RLS authenticated callers may ONLY evaluate their own (SELECT auth.uid()).
--    - Legitimate server-side callers operating under service_role (NestJS DatabaseService / workers)
--      or database owner roles (postgres / supabase_admin) retain full operational access.
CREATE OR REPLACE FUNCTION private.effective_feature_access(
  p_user_id uuid,
  p_feature public.feature_key
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    WHEN COALESCE(NULLIF(NULLIF(current_setting('role', true), ''), 'none'), session_user)
         NOT IN ('service_role', 'postgres', 'supabase_admin')
     AND p_user_id IS DISTINCT FROM (SELECT auth.uid()) THEN false
    ELSE COALESCE((
      SELECT u.status = 'active'
         AND fc.enabled
         AND COALESCE(uao.enabled, fc.default_user_enabled)
        FROM public.users u
        JOIN public.feature_controls fc ON fc.feature_key = p_feature
        LEFT JOIN public.user_access_overrides uao
          ON uao.user_id = u.id AND uao.feature_key = p_feature
       WHERE u.id = p_user_id
    ), false)
  END;
$$;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.effective_feature_access(uuid, public.feature_key) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.effective_feature_access(uuid, public.feature_key) TO authenticated, service_role;

COMMIT;
