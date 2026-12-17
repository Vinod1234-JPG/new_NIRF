-- Restore RLS visibility for Super Admin, Dean, and HOD accounts without enrolled MFA (aal1)
-- Preserves strict AAL2 enforcement whenever a user has a verified MFA factor enrolled in auth.mfa_factors.
CREATE OR REPLACE FUNCTION public.nirf_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role
  FROM public.nirf_memberships
  WHERE user_id = (SELECT auth.uid())
    AND is_active
    AND (
      role IN ('coordinator', 'faculty')
      OR (SELECT auth.jwt())->>'aal' = 'aal2'
      OR NOT EXISTS (
        SELECT 1
        FROM auth.mfa_factors mf
        WHERE mf.user_id = (SELECT auth.uid())
          AND mf.status::text = 'verified'
      )
    )
$$;
