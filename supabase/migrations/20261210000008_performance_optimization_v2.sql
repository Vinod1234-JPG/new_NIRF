-- Non-Destructive Performance Optimization v2 (Additive Indexes + InitPlan RLS Helpers)
-- Zero schema modifications, zero data mutations, 100% rollback-safe via DROP INDEX IF EXISTS.

-- 1. Partial covering indexes for nirf_overview() and active record lookups (enables Index-Only Scans)
CREATE INDEX IF NOT EXISTS idx_nirf_records_overview_cover
  ON public.nirf_records (cycle_id, department_id, category_id)
  INCLUDE (updated_at)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nirf_records_cat_dept_overview_cover
  ON public.nirf_records (category_id, department_id)
  INCLUDE (updated_at)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nirf_records_source_row_order
  ON public.nirf_records (category_id, cycle_id, department_id, source_row, created_at, id)
  WHERE deleted_at IS NULL;

-- 2. Accelerate @> containment lookups on nirf_config (used by loadCustomModulesSnapshot)
CREATE INDEX IF NOT EXISTS idx_nirf_config_value_gin
  ON public.nirf_config USING gin (value jsonb_path_ops);

CREATE INDEX IF NOT EXISTS idx_nirf_config_custom_modules_only
  ON public.nirf_config (id DESC)
  WHERE (value->>'kind') = 'custom_modules';

-- 3. Covering index for nirf_memberships auth/RBAC checks & coordinator audit log lookup
CREATE INDEX IF NOT EXISTS idx_nirf_memberships_user_active_cover
  ON public.nirf_memberships (user_id)
  INCLUDE (role, department_id, is_active, full_name);

CREATE INDEX IF NOT EXISTS idx_nirf_audit_actor_dept_created
  ON public.nirf_audit (actor_id, department_id, created_at DESC);

-- 4. InitPlan-optimized RLS helper functions: wrap auth.uid() / auth.jwt() in scalar subselects
--    so PostgreSQL evaluates identity once per query instead of per scanned row.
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
    AND (role = 'coordinator' OR (SELECT auth.jwt())->>'aal' = 'aal2')
$$;

CREATE OR REPLACE FUNCTION public.nirf_department()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT department_id
  FROM public.nirf_memberships
  WHERE user_id = (SELECT auth.uid())
    AND is_active
$$;

CREATE OR REPLACE FUNCTION public.nirf_access(cat text, dept uuid, writing boolean DEFAULT false)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    public.nirf_role() = 'super_admin'
    OR (NOT writing AND public.nirf_role() = 'dean')
    OR (
      public.nirf_role() IN ('department_admin', 'coordinator')
      AND dept = public.nirf_department()
      AND EXISTS (
        SELECT 1 FROM public.nirf_categories c
        WHERE c.id = cat AND c.scope = 'verified-department-and-category-assignment'
      )
      AND (
        public.nirf_role() = 'department_admin'
        OR EXISTS (
          SELECT 1 FROM public.nirf_assignments a
          WHERE a.user_id = (SELECT auth.uid()) AND a.category_id = cat
        )
      )
    ),
    false
  )
$$;

-- 5. Refresh planner statistics on hot tables
ANALYZE public.nirf_records;
ANALYZE public.nirf_config;
ANALYZE public.nirf_memberships;
ANALYZE public.nirf_assignments;
ANALYZE public.nirf_audit;
