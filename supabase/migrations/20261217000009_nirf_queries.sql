-- Additive Non-Destructive Queries & Coordinator Fix Workflow Table
-- Zero modifications to existing tables or data; 100% rollback-safe.

CREATE TABLE IF NOT EXISTS public.nirf_queries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_code text NOT NULL,
  category_id text NOT NULL,
  category_name text NOT NULL DEFAULT '',
  cycle_id uuid REFERENCES public.nirf_cycles(id) ON DELETE SET NULL,
  department_id uuid REFERENCES public.nirf_departments(id) ON DELETE SET NULL,
  record_id uuid REFERENCES public.nirf_records(id) ON DELETE SET NULL,
  field_key text,
  field_label text,
  row_summary text NOT NULL DEFAULT '',
  assigned_coordinator_id uuid REFERENCES public.nirf_memberships(user_id) ON DELETE SET NULL,
  created_by uuid NOT NULL,
  created_by_name text NOT NULL,
  created_by_role text NOT NULL CHECK (created_by_role IN ('super_admin', 'dean', 'department_admin', 'developer')),
  message text NOT NULL CHECK (length(trim(message)) BETWEEN 3 AND 1500),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'closed')),
  coordinator_reply text,
  resolved_by uuid,
  resolved_by_name text,
  resolved_at timestamptz,
  closed_by uuid,
  closed_by_name text,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nirf_queries_dept_status_created
  ON public.nirf_queries (department_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nirf_queries_coord_status_created
  ON public.nirf_queries (assigned_coordinator_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nirf_queries_cat_record_status
  ON public.nirf_queries (category_id, record_id, status);

CREATE INDEX IF NOT EXISTS idx_nirf_queries_status_created
  ON public.nirf_queries (status, created_at DESC);

ALTER TABLE public.nirf_queries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nirf_queries FROM anon, authenticated;
GRANT SELECT ON public.nirf_queries TO authenticated;
GRANT ALL ON public.nirf_queries TO service_role;

DROP POLICY IF EXISTS queries_read ON public.nirf_queries;
CREATE POLICY queries_read ON public.nirf_queries
  FOR SELECT TO authenticated
  USING (
    public.nirf_role() IN ('super_admin', 'dean')
    OR (
      public.nirf_role() = 'department_admin'
      AND department_id = public.nirf_department()
    )
    OR (
      public.nirf_role() = 'coordinator'
      AND department_id = public.nirf_department()
      AND (
        assigned_coordinator_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1
          FROM public.nirf_assignments a
          WHERE a.user_id = (SELECT auth.uid())
            AND a.category_id = nirf_queries.category_id
        )
      )
    )
  );

ANALYZE public.nirf_queries;
