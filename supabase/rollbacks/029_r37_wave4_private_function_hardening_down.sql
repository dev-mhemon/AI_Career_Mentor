-- supabase/rollbacks/029_r37_wave4_private_function_hardening_down.sql
-- Rollback for 029_r37_wave4_private_function_hardening.sql (R37-031):
-- Restores the prior 015_functions.sql definitions and grants for private.is_admin()
-- and private.effective_feature_access(uuid, public.feature_key).
BEGIN;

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
       AND u.status = 'active'
  );
$$;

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
  SELECT COALESCE((
    SELECT u.status = 'active'
       AND fc.enabled
       AND COALESCE(uao.enabled, fc.default_user_enabled)
      FROM public.users u
      JOIN public.feature_controls fc ON fc.feature_key = p_feature
      LEFT JOIN public.user_access_overrides uao
        ON uao.user_id = u.id AND uao.feature_key = p_feature
     WHERE u.id = p_user_id
  ), false);
$$;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.effective_feature_access(uuid, public.feature_key) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.effective_feature_access(uuid, public.feature_key) TO authenticated, service_role;

COMMIT;
