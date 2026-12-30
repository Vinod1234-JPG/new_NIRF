-- Archive instead of delete, and approval enforced inside the database (owner decision 2026-12-30)
--
-- 1. Removing an Excel module or a department now archives it. These two columns mark what
--    is archived; no row or file is deleted.
-- 2. nirf_save_record() can be called directly by any signed-in user, and rows it created
--    were 'approved' by default. It now sets the approval stage itself, with the same rules
--    as the website (src/features/portal/pipeline.ts).
--
-- Additive only: existing rows and their approval stages are not changed.

-- ---------------------------------------------------------------------------
-- 1. Archive markers
-- ---------------------------------------------------------------------------
ALTER TABLE public.nirf_departments ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.nirf_categories ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. First approval stage for an item submitted by a role.
--    Mirrors resolveInitialApprovalStage(): the first gate above the submitter that
--    Super Admin has left ON; a missing setting counts as ON.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.nirf_initial_stage(p_role text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  settings jsonb;
  lvl int := CASE p_role
    WHEN 'coordinator' THEN 1
    WHEN 'department_admin' THEN 2
    WHEN 'dean' THEN 3
    WHEN 'super_admin' THEN 4
    WHEN 'developer' THEN 4
    ELSE 0
  END;
BEGIN
  SELECT value INTO settings
  FROM nirf_config
  WHERE value @> '{"kind":"pipeline_settings"}'::jsonb
  ORDER BY id DESC
  LIMIT 1;
  settings := COALESCE(settings, '{}'::jsonb);

  IF lvl < 1 AND settings->'coordinatorApproval' IS DISTINCT FROM 'false'::jsonb THEN
    RETURN 'pending_coordinator';
  END IF;
  IF lvl < 2 AND settings->'hodApproval' IS DISTINCT FROM 'false'::jsonb THEN
    RETURN 'pending_hod';
  END IF;
  IF lvl < 3 AND settings->'deanApproval' IS DISTINCT FROM 'false'::jsonb THEN
    RETURN 'pending_dean';
  END IF;
  IF lvl < 4 AND settings->'superAdminApproval' IS DISTINCT FROM 'false'::jsonb THEN
    RETURN 'pending_super_admin';
  END IF;
  RETURN 'approved';
END $$;

-- Internal helper: only nirf_save_record (security definer) needs it.
REVOKE ALL ON FUNCTION public.nirf_initial_stage(text) FROM public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. nirf_save_record: same checks as 20261217000010, plus archived sheets and stage.
-- ---------------------------------------------------------------------------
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
  actor_role text := nirf_role();
  is_returned boolean;
BEGIN
  SELECT * INTO c FROM nirf_categories WHERE id = p_category;
  IF NOT FOUND OR c.view_kind IN ('guidance', 'analytics') THEN
    RAISE EXCEPTION 'Category is read-only';
  END IF;
  IF c.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'This worksheet has been archived';
  END IF;

  dept := CASE
    WHEN actor_role IN ('department_admin', 'coordinator', 'faculty') THEN nirf_department()
    ELSE p_department
  END;

  IF NOT nirf_access(p_category, dept, true) THEN RAISE EXCEPTION 'Access denied'; END IF;
  IF c.scope = 'institutional' AND dept IS NOT NULL THEN RAISE EXCEPTION 'Institutional category cannot be assigned to a department'; END IF;
  IF c.scope = 'trusted-identity-mapping-required' AND actor_role <> 'super_admin' THEN RAISE EXCEPTION 'Trusted ownership mapping required'; END IF;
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
    INSERT INTO nirf_records(
      category_id, cycle_id, department_id, values,
      approval_stage, submitted_by, submitted_role, approval_updated_at, approval_updated_by
    )
    VALUES(
      p_category, p_cycle, dept, p_values,
      nirf_initial_stage(actor_role), auth.uid(), actor_role, now(), auth.uid()
    )
    RETURNING * INTO saved;
  ELSIF p_delete THEN
    -- Archiving keeps the stage the row had.
    UPDATE nirf_records
    SET values = p_values,
        revision = revision + 1,
        updated_by = auth.uid(),
        updated_at = now(),
        deleted_at = now()
    WHERE id = p_id
    RETURNING * INTO saved;
  ELSE
    -- Fixing a returned row restarts the chain for its ORIGINAL submitter;
    -- any other edit is a new submission by the person editing.
    is_returned := oldrow.approval_stage LIKE 'returned\_%';
    UPDATE nirf_records
    SET values = p_values,
        revision = revision + 1,
        updated_by = auth.uid(),
        updated_at = now(),
        deleted_at = NULL,
        approval_stage = nirf_initial_stage(
          CASE
            WHEN NOT is_returned THEN actor_role
            WHEN oldrow.submitted_role IN ('super_admin', 'developer') THEN 'dean'
            ELSE oldrow.submitted_role
          END
        ),
        submitted_by = CASE WHEN is_returned THEN oldrow.submitted_by ELSE auth.uid() END,
        submitted_role = CASE WHEN is_returned THEN oldrow.submitted_role ELSE actor_role END,
        rejection_reason = NULL,
        approval_updated_at = now(),
        approval_updated_by = auth.uid()
    WHERE id = p_id
    RETURNING * INTO saved;
  END IF;

  INSERT INTO nirf_audit(actor_id, actor_role, department_id, category_id, record_id, action, before_values, after_values, revision)
  VALUES(
    auth.uid(),
    actor_role,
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
