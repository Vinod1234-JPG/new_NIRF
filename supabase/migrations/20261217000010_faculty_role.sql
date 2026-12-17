-- Additive Non-Destructive Faculty Role Support (6th Portal Role)
-- Safe & idempotent: expands role checks to include 'faculty' while preserving all existing records and security rules.

-- 1. Safely update public.nirf_memberships CHECK constraints so 'faculty' is permitted with a required department_id
DO $$
DECLARE
  con_rec record;
BEGIN
  FOR con_rec IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'nirf_memberships'
      AND c.contype = 'c'
  LOOP
    EXECUTE format('ALTER TABLE public.nirf_memberships DROP CONSTRAINT IF EXISTS %I', con_rec.conname);
  END LOOP;
END $$;

ALTER TABLE public.nirf_memberships
  ADD CONSTRAINT nirf_memberships_role_check
  CHECK (role IN ('developer', 'super_admin', 'dean', 'department_admin', 'coordinator', 'faculty'));

ALTER TABLE public.nirf_memberships
  ADD CONSTRAINT nirf_memberships_dept_required_check
  CHECK (role NOT IN ('department_admin', 'coordinator', 'faculty') OR department_id IS NOT NULL);

-- 2. Update InitPlan RLS helpers to recognize 'faculty' alongside 'coordinator'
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
      public.nirf_role() IN ('department_admin', 'coordinator', 'faculty')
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

CREATE OR REPLACE FUNCTION public.nirf_save_record(
  p_category text,
  p_cycle uuid,
  p_department uuid,
  p_values jsonb,
  p_id uuid DEFAULT NULL,
  p_revision integer DEFAULT NULL,
  p_delete boolean DEFAULT false
)
RETURNS public.nirf_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  oldrow nirf_records;
  saved nirf_records;
  c nirf_categories;
  pair record;
  field jsonb;
  dept uuid;
  deptcode text;
BEGIN
  SELECT * INTO c FROM nirf_categories WHERE id = p_category;
  IF NOT FOUND OR c.view_kind IN ('guidance', 'analytics') THEN
    RAISE EXCEPTION 'Category is read-only';
  END IF;

  dept := CASE
    WHEN nirf_role() IN ('department_admin', 'coordinator', 'faculty') THEN nirf_department()
    ELSE p_department
  END;

  IF NOT nirf_access(p_category, dept, true) THEN RAISE EXCEPTION 'Access denied'; END IF;
  IF c.scope = 'institutional' AND dept IS NOT NULL THEN RAISE EXCEPTION 'Institutional category cannot be assigned to a department'; END IF;
  IF c.scope = 'trusted-identity-mapping-required' AND nirf_role() <> 'super_admin' THEN RAISE EXCEPTION 'Trusted ownership mapping required'; END IF;
  IF c.scope = 'verified-department-and-category-assignment' AND dept IS NULL THEN RAISE EXCEPTION 'Choose the owning department'; END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO oldrow FROM nirf_records WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR oldrow.category_id <> p_category OR oldrow.cycle_id <> p_cycle OR oldrow.department_id IS DISTINCT FROM dept OR NOT nirf_access(oldrow.category_id, oldrow.department_id, true) THEN
      RAISE EXCEPTION 'Record unavailable';
    END IF;
    IF oldrow.revision IS DISTINCT FROM p_revision THEN
      RAISE EXCEPTION 'Revision conflict. Reload the current record.';
    END IF;
  END IF;

  IF jsonb_typeof(p_values) <> 'object' OR p_values = '{}'::jsonb THEN RAISE EXCEPTION 'Enter source values'; END IF;
  IF octet_length(p_values::text) > 100000 THEN RAISE EXCEPTION 'Record too large'; END IF;

  SELECT code INTO deptcode FROM nirf_departments WHERE id = dept;
  FOR pair IN SELECT * FROM jsonb_each(p_values) LOOP
    SELECT f INTO field FROM jsonb_array_elements(c.fields) f WHERE f->>'key' = pair.key;
    IF field IS NULL OR (field->>'computed')::boolean THEN RAISE EXCEPTION 'Unknown or calculated field'; END IF;
    IF field->>'type' = 'number' THEN
      IF jsonb_typeof(pair.value) <> 'number' THEN RAISE EXCEPTION 'Expected number'; END IF;
      IF pair.value::text::numeric < 0 THEN RAISE EXCEPTION 'Number cannot be negative'; END IF;
    ELSE
      IF jsonb_typeof(pair.value) <> 'string' OR length(pair.value#>>'{}') > 4000 THEN RAISE EXCEPTION 'Invalid text value'; END IF;
      IF jsonb_array_length(field->'options') > 0 AND pair.value#>>'{}' <> '' AND NOT (field->'options' @> jsonb_build_array(pair.value)) THEN RAISE EXCEPTION 'Invalid source option'; END IF;
      IF field->>'type' = 'date' AND pair.value#>>'{}' <> '' THEN PERFORM (pair.value#>>'{}')::date; END IF;
    END IF;
    IF (field->>'department')::boolean AND deptcode IS NOT NULL AND pair.value#>>'{}' <> deptcode THEN
      RAISE EXCEPTION 'Department value does not match authorized scope';
    END IF;
  END LOOP;

  IF p_id IS NULL THEN
    IF p_delete THEN RAISE EXCEPTION 'Cannot delete a missing record'; END IF;
    INSERT INTO nirf_records(category_id, cycle_id, department_id, values)
    VALUES(p_category, p_cycle, dept, p_values)
    RETURNING * INTO saved;
  ELSE
    UPDATE nirf_records
    SET values = p_values,
        revision = revision + 1,
        updated_by = auth.uid(),
        updated_at = now(),
        deleted_at = CASE WHEN p_delete THEN now() ELSE NULL END
    WHERE id = p_id
    RETURNING * INTO saved;
  END IF;

  INSERT INTO nirf_audit(actor_id, actor_role, department_id, category_id, record_id, action, before_values, after_values, revision)
  VALUES(
    auth.uid(),
    nirf_role(),
    dept,
    p_category,
    saved.id,
    CASE WHEN p_delete THEN 'record.deleted' WHEN p_id IS NULL THEN 'record.created' WHEN oldrow.deleted_at IS NOT NULL THEN 'record.restored' ELSE 'record.updated' END,
    oldrow.values,
    saved.values,
    saved.revision
  );
  RETURN saved;
END $$;

-- 3. Update RLS read policies on memberships, audit, and queries (if queries table exists)
DROP POLICY IF EXISTS members_read ON public.nirf_memberships;
CREATE POLICY members_read ON public.nirf_memberships
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.nirf_role() = 'super_admin'
    OR (public.nirf_role() = 'department_admin' AND department_id = public.nirf_department())
    OR (public.nirf_role() = 'coordinator' AND role = 'faculty' AND department_id = public.nirf_department())
  );

DROP POLICY IF EXISTS assignments_read ON public.nirf_assignments;
CREATE POLICY assignments_read ON public.nirf_assignments
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.nirf_role() = 'super_admin'
    OR (
      public.nirf_role() = 'department_admin'
      AND EXISTS (
        SELECT 1 FROM public.nirf_memberships m
        WHERE m.user_id = nirf_assignments.user_id
          AND m.department_id = public.nirf_department()
      )
    )
    OR (
      public.nirf_role() = 'coordinator'
      AND EXISTS (
        SELECT 1 FROM public.nirf_memberships m
        WHERE m.user_id = nirf_assignments.user_id
          AND m.role = 'faculty'
          AND m.department_id = public.nirf_department()
      )
    )
  );

DROP POLICY IF EXISTS audit_read ON public.nirf_audit;
CREATE POLICY audit_read ON public.nirf_audit
  FOR SELECT TO authenticated
  USING (
    public.nirf_role() IN ('super_admin', 'dean')
    OR (public.nirf_role() = 'developer' AND actor_role = 'developer')
    OR (public.nirf_role() = 'department_admin' AND department_id = public.nirf_department())
    OR (public.nirf_role() IN ('coordinator', 'faculty') AND actor_id = (SELECT auth.uid()) AND department_id = public.nirf_department())
  );

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'nirf_queries'
  ) THEN
    EXECUTE 'GRANT ALL ON public.nirf_queries TO service_role';
    EXECUTE 'DROP POLICY IF EXISTS queries_read ON public.nirf_queries';
    EXECUTE $pol$
      CREATE POLICY queries_read ON public.nirf_queries
        FOR SELECT TO authenticated
        USING (
          public.nirf_role() IN ('super_admin', 'dean')
          OR (
            public.nirf_role() = 'department_admin'
            AND department_id = public.nirf_department()
          )
          OR (
            public.nirf_role() IN ('coordinator', 'faculty')
            AND department_id = public.nirf_department()
            AND (
              assigned_coordinator_id = (SELECT auth.uid())
              OR EXISTS (
                SELECT 1 FROM public.nirf_assignments a
                WHERE a.user_id = (SELECT auth.uid())
                  AND a.category_id = nirf_queries.category_id
              )
            )
          )
        )
    $pol$;
  END IF;
END $$;

ANALYZE public.nirf_memberships;
