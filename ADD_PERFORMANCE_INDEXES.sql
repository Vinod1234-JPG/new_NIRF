-- Additive Non-Destructive Performance Indexes for Supabase PostgreSQL
-- Run once in Supabase Dashboard -> SQL Editor (zero schema/API breaking changes)

CREATE INDEX IF NOT EXISTS idx_nirf_records_cat_cycle_dept_active
  ON public.nirf_records (category_id, cycle_id, department_id, created_at ASC, id ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nirf_records_cycle_dept_active
  ON public.nirf_records (cycle_id, department_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nirf_records_cat_updated
  ON public.nirf_records (category_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nirf_records_dept_cat_updated
  ON public.nirf_records (department_id, category_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nirf_audit_created_at
  ON public.nirf_audit (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nirf_audit_dept_created_at
  ON public.nirf_audit (department_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nirf_memberships_dept_active
  ON public.nirf_memberships (department_id, full_name)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_nirf_assignments_user_cat
  ON public.nirf_assignments (user_id, category_id);

CREATE INDEX IF NOT EXISTS idx_nirf_assignments_category
  ON public.nirf_assignments (category_id);

CREATE INDEX IF NOT EXISTS idx_nirf_evidence_record_created
  ON public.nirf_evidence (record_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nirf_config_kind_id
  ON public.nirf_config ((value->>'kind'), id DESC);
