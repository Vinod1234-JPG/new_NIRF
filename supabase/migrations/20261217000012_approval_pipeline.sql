-- Additive Non-Destructive Approval & Upload Pipeline Support
-- Existing nirf_records rows default to 'approved' so zero historical data disappears.

ALTER TABLE public.nirf_records
  ADD COLUMN IF NOT EXISTS approval_stage text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS submitted_role text,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS approval_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_updated_by uuid REFERENCES auth.users(id);

ALTER TABLE public.nirf_records
  DROP CONSTRAINT IF EXISTS nirf_records_approval_stage_check;

ALTER TABLE public.nirf_records
  ADD CONSTRAINT nirf_records_approval_stage_check
  CHECK (
    approval_stage IN (
      'pending_coordinator',
      'pending_hod',
      'pending_dean',
      'approved',
      'rejected'
    )
  );

-- Partial index for fast stage-scoped overview counts and pending approval queues
CREATE INDEX IF NOT EXISTS idx_nirf_records_pipeline_stage
  ON public.nirf_records (approval_stage, department_id, category_id, cycle_id)
  WHERE deleted_at IS NULL;

-- Stage-aware overview RPC used by dashboard KPIs, analytics, and module progress
CREATE OR REPLACE FUNCTION public.nirf_overview_by_stage(
  p_cycle uuid DEFAULT NULL,
  p_department uuid DEFAULT NULL,
  p_stages text[] DEFAULT NULL
)
RETURNS TABLE(
  category_id text,
  department_id uuid,
  records bigint,
  last_updated timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT
    r.category_id,
    r.department_id,
    count(*),
    max(r.updated_at)
  FROM public.nirf_records r
  WHERE r.deleted_at IS NULL
    AND (p_cycle IS NULL OR r.cycle_id = p_cycle)
    AND (p_department IS NULL OR r.department_id = p_department)
    AND (p_stages IS NULL OR r.approval_stage = ANY(p_stages))
  GROUP BY r.category_id, r.department_id
$$;

REVOKE ALL ON FUNCTION public.nirf_overview_by_stage(uuid, uuid, text[]) FROM public;
GRANT EXECUTE ON FUNCTION public.nirf_overview_by_stage(uuid, uuid, text[]) TO authenticated;

-- Enforce stage isolation at PostgreSQL RLS level as well as server APIs
DROP POLICY IF EXISTS records_read ON public.nirf_records;
CREATE POLICY records_read ON public.nirf_records
  FOR SELECT TO authenticated
  USING (
    public.nirf_access(category_id, department_id, false)
    AND (
      approval_stage = 'approved'
      OR (public.nirf_role() = 'dean' AND approval_stage = 'pending_dean')
      OR (
        public.nirf_role() = 'department_admin'
        AND approval_stage IN ('pending_hod', 'pending_dean', 'rejected')
      )
      OR (
        public.nirf_role() IN ('coordinator', 'faculty')
        AND approval_stage IN (
          'pending_coordinator',
          'pending_hod',
          'pending_dean',
          'rejected'
        )
      )
    )
  );

ANALYZE public.nirf_records;
