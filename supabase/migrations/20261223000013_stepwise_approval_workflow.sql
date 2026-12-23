-- Step-by-step approval workflow (owner decision 2026-12-23)
--
--   Faculty -> Coordinator -> HOD -> Dean -> Super Admin -> Approved
--
-- * Super Admin becomes the final approval gate (new stage 'pending_super_admin').
-- * A rejection returns the item ONE level down with a message, instead of straight
--   back to the uploader: returned_dean / returned_hod / returned_coordinator /
--   returned_faculty.
-- * Supporting documents (nirf_evidence) follow the same chain.
--
-- Additive and non-destructive: existing approved rows stay approved; legacy
-- 'rejected' rows are moved to the returned stage of whoever submitted them.

-- ---------------------------------------------------------------------------
-- 1. Records: new stages
-- ---------------------------------------------------------------------------
ALTER TABLE public.nirf_records
  DROP CONSTRAINT IF EXISTS nirf_records_approval_stage_check;

UPDATE public.nirf_records
SET approval_stage = CASE submitted_role
    WHEN 'coordinator' THEN 'returned_coordinator'
    WHEN 'department_admin' THEN 'returned_hod'
    WHEN 'dean' THEN 'returned_dean'
    ELSE 'returned_faculty'
  END
WHERE approval_stage = 'rejected';

ALTER TABLE public.nirf_records
  ADD CONSTRAINT nirf_records_approval_stage_check
  CHECK (
    approval_stage IN (
      'pending_coordinator',
      'pending_hod',
      'pending_dean',
      'pending_super_admin',
      'approved',
      'returned_faculty',
      'returned_coordinator',
      'returned_hod',
      'returned_dean'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Level helpers used by row-level security
--    Role level:  faculty 0, coordinator 1, department_admin 2, dean 3, super_admin 4
--    Stage level: how far up the chain an item is (returned items sit with holder)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.nirf_role_level(p_role text)
RETURNS int
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_role
    WHEN 'faculty' THEN 0
    WHEN 'coordinator' THEN 1
    WHEN 'department_admin' THEN 2
    WHEN 'dean' THEN 3
    WHEN 'super_admin' THEN 4
    ELSE 5
  END
$$;

CREATE OR REPLACE FUNCTION public.nirf_stage_level(p_stage text)
RETURNS int
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_stage
    WHEN 'returned_faculty' THEN 0
    WHEN 'pending_coordinator' THEN 1
    WHEN 'returned_coordinator' THEN 1
    WHEN 'pending_hod' THEN 2
    WHEN 'returned_hod' THEN 2
    WHEN 'pending_dean' THEN 3
    WHEN 'returned_dean' THEN 3
    WHEN 'pending_super_admin' THEN 4
    ELSE 5
  END
$$;

GRANT EXECUTE ON FUNCTION public.nirf_role_level(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nirf_stage_level(text) TO authenticated;

-- A role sees items that have reached its own level or beyond.
DROP POLICY IF EXISTS records_read ON public.nirf_records;
CREATE POLICY records_read ON public.nirf_records
  FOR SELECT TO authenticated
  USING (
    public.nirf_access(category_id, department_id, false)
    AND (
      approval_stage = 'approved'
      OR public.nirf_stage_level(approval_stage) >= public.nirf_role_level(public.nirf_role())
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Supporting documents follow the same chain
-- ---------------------------------------------------------------------------
ALTER TABLE public.nirf_evidence
  ALTER COLUMN record_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS category_id text,
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.nirf_departments(id),
  ADD COLUMN IF NOT EXISTS cycle_id uuid REFERENCES public.nirf_cycles(id),
  ADD COLUMN IF NOT EXISTS note text,
  ADD COLUMN IF NOT EXISTS mime_type text,
  ADD COLUMN IF NOT EXISTS size_bytes bigint,
  ADD COLUMN IF NOT EXISTS approval_stage text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS submitted_role text,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS approval_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_updated_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- Backfill scope for documents that were attached to a record.
UPDATE public.nirf_evidence e
SET category_id = r.category_id,
    department_id = r.department_id,
    cycle_id = r.cycle_id
FROM public.nirf_records r
WHERE e.record_id = r.id
  AND e.category_id IS NULL;

ALTER TABLE public.nirf_evidence
  DROP CONSTRAINT IF EXISTS nirf_evidence_approval_stage_check;
ALTER TABLE public.nirf_evidence
  ADD CONSTRAINT nirf_evidence_approval_stage_check
  CHECK (
    approval_stage IN (
      'pending_coordinator',
      'pending_hod',
      'pending_dean',
      'pending_super_admin',
      'approved',
      'returned_faculty',
      'returned_coordinator',
      'returned_hod',
      'returned_dean'
    )
  );

CREATE INDEX IF NOT EXISTS idx_nirf_evidence_pipeline_stage
  ON public.nirf_evidence (approval_stage, department_id, category_id, cycle_id)
  WHERE deleted_at IS NULL;

DROP POLICY IF EXISTS evidence_read ON public.nirf_evidence;
CREATE POLICY evidence_read ON public.nirf_evidence
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.nirf_access(category_id, department_id, false)
    AND (
      approval_stage = 'approved'
      OR public.nirf_stage_level(approval_stage) >= public.nirf_role_level(public.nirf_role())
    )
  );

-- Allow PDF, images, Word and Excel supporting documents up to 10 MB.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]
WHERE id = 'nirf-evidence';

ANALYZE public.nirf_records;
ANALYZE public.nirf_evidence;
