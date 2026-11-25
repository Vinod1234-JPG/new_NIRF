-- ==============================================================================
-- NIRF ENGINEERING DATA MANAGEMENT PORTAL
-- MIGRATION 02: Row-Level Security (RLS) & Multi-Tenant Data Isolation
-- ==============================================================================

-- 1. HELPER FUNCTIONS FOR RLS EVALUATION
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_current_user_role()
RETURNS TEXT AS $$
    SELECT role_id FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.get_current_user_department()
RETURNS UUID AS $$
    SELECT department_id FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.is_super_admin_or_developer()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid()
          AND is_active = true
          AND role_id IN ('super_admin', 'developer')
    );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 2. ENABLE RLS ON ALL PUBLIC TABLES
-- ------------------------------------------------------------------------------

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coordinator_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workbook_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worksheet_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.formula_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workbook_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worksheet_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cell_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 3. POLICIES: ROLES & DEPARTMENTS
-- ------------------------------------------------------------------------------

CREATE POLICY "Roles are readable by authenticated users"
    ON public.roles FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Departments are readable by authenticated users"
    ON public.departments FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Super Admins can manage departments"
    ON public.departments FOR ALL
    TO authenticated
    USING (public.is_super_admin_or_developer())
    WITH CHECK (public.is_super_admin_or_developer());

-- 4. POLICIES: PROFILES
-- ------------------------------------------------------------------------------

CREATE POLICY "Users can read own profile"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (id = auth.uid() OR public.is_super_admin_or_developer());

CREATE POLICY "Super Admins can manage profiles"
    ON public.profiles FOR ALL
    TO authenticated
    USING (public.is_super_admin_or_developer())
    WITH CHECK (public.is_super_admin_or_developer());

-- 5. POLICIES: DEPARTMENT MEMBERSHIPS & ASSIGNMENTS
-- ------------------------------------------------------------------------------

CREATE POLICY "Memberships viewable by department members or Super Admin"
    ON public.department_memberships FOR SELECT
    TO authenticated
    USING (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    );

CREATE POLICY "Dept Admins and Super Admins manage assignments"
    ON public.coordinator_assignments FOR ALL
    TO authenticated
    USING (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    )
    WITH CHECK (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    );

-- 6. POLICIES: TEMPLATES & FORMULAS (READ-ONLY FOR NORMAL USERS)
-- ------------------------------------------------------------------------------

CREATE POLICY "Templates readable by all authenticated users"
    ON public.workbook_templates FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Template versions readable by all authenticated users"
    ON public.template_versions FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Worksheet definitions readable by all authenticated users"
    ON public.worksheet_definitions FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Formula definitions readable by all authenticated users"
    ON public.formula_definitions FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Developers manage templates and formulas"
    ON public.workbook_templates FOR ALL
    TO authenticated
    USING (public.get_current_user_role() = 'developer')
    WITH CHECK (public.get_current_user_role() = 'developer');

-- 7. POLICIES: WORKSHEET RECORDS & CELL VALUES (STRICT DEPARTMENT ISOLATION)
-- ------------------------------------------------------------------------------

CREATE POLICY "Records readable by department members or Super Admin"
    ON public.worksheet_records FOR SELECT
    TO authenticated
    USING (
        department_id = public.get_current_user_department()
        OR department_id IS NULL -- Institutional common records
        OR public.is_super_admin_or_developer()
    );

CREATE POLICY "Records writable only by assigned department members"
    ON public.worksheet_records FOR INSERT
    TO authenticated
    WITH CHECK (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    );

CREATE POLICY "Records updatable only by assigned department members"
    ON public.worksheet_records FOR UPDATE
    TO authenticated
    USING (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    )
    WITH CHECK (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    );

CREATE POLICY "Cell values readable by parent record access"
    ON public.cell_values FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.worksheet_records r
            WHERE r.id = cell_values.record_id
              AND (
                  r.department_id = public.get_current_user_department()
                  OR r.department_id IS NULL
                  OR public.is_super_admin_or_developer()
              )
        )
    );

CREATE POLICY "Cell values writable by parent record department members"
    ON public.cell_values FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.worksheet_records r
            WHERE r.id = cell_values.record_id
              AND (
                  r.department_id = public.get_current_user_department()
                  OR public.is_super_admin_or_developer()
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.worksheet_records r
            WHERE r.id = cell_values.record_id
              AND (
                  r.department_id = public.get_current_user_department()
                  OR public.is_super_admin_or_developer()
              )
        )
    );

-- 8. POLICIES: SUBMISSIONS & WORKFLOW
-- ------------------------------------------------------------------------------

CREATE POLICY "Submissions readable by department members or Super Admin"
    ON public.submissions FOR SELECT
    TO authenticated
    USING (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    );

CREATE POLICY "Submissions manageable by department members or Super Admin"
    ON public.submissions FOR ALL
    TO authenticated
    USING (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    )
    WITH CHECK (
        department_id = public.get_current_user_department()
        OR public.is_super_admin_or_developer()
    );

-- 9. POLICIES: EVIDENCE & AUDIT LOGS
-- ------------------------------------------------------------------------------

CREATE POLICY "Evidence readable by department members or Super Admin"
    ON public.evidence_documents FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.submissions s
            WHERE s.id = evidence_documents.submission_id
              AND (
                  s.department_id = public.get_current_user_department()
                  OR public.is_super_admin_or_developer()
              )
        )
    );

CREATE POLICY "Evidence uploadable by department members"
    ON public.evidence_documents FOR INSERT
    TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.submissions s
            WHERE s.id = evidence_documents.submission_id
              AND (
                  s.department_id = public.get_current_user_department()
                  OR public.is_super_admin_or_developer()
              )
        )
    );

CREATE POLICY "Audit logs readable only by Super Admin and Developer"
    ON public.audit_logs FOR SELECT
    TO authenticated
    USING (public.is_super_admin_or_developer());

-- Notice: No UPDATE or DELETE policy exists for public.audit_logs!
-- This guarantees that audit logs remain strictly append-only.
