-- ==============================================================================
-- NIRF ENGINEERING DATA MANAGEMENT PORTAL
-- MIGRATION 01: Core Relational Schema
-- ==============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. IDENTITIES, ROLES & DEPARTMENTS
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.roles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT
);

INSERT INTO public.roles (id, name, description) VALUES
    ('developer', 'Developer', 'Platform developer with full technical and configuration access'),
    ('super_admin', 'Super Admin', 'Institution-wide administrative and accreditation oversight'),
    ('department_admin', 'Department Admin', 'Head of Department or departmental administrator'),
    ('coordinator', 'Department NIRF Coordinator', 'Departmental faculty member collecting NIRF data')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.departments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY, -- Maps to auth.users.id
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    phone TEXT,
    designation TEXT,
    role_id TEXT NOT NULL REFERENCES public.roles(id),
    department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.department_memberships (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
    role_id TEXT NOT NULL REFERENCES public.roles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, department_id, role_id)
);

CREATE TABLE IF NOT EXISTS public.coordinator_assignments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    coordinator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
    workbook_code TEXT NOT NULL, -- TLR, RP, GO, OI, PR
    worksheet_name TEXT,         -- Specific sheet or NULL for all in workbook
    allowed_range TEXT,          -- Cell range restriction or NULL for full sheet
    assigned_by UUID REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. ASSESSMENT CYCLES & REPORTING PERIODS
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.assessment_cycles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL UNIQUE,          -- e.g. "NIRF 2026 Assessment"
    nirf_year INT NOT NULL,             -- e.g. 2026
    academic_year TEXT NOT NULL,        -- e.g. "2024-25"
    financial_year TEXT NOT NULL,       -- e.g. "2024-25"
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'closed', 'archived')),
    cutoff_date DATE,
    submission_deadline TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. WORKBOOK TEMPLATES & METADATA
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.workbook_templates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code TEXT NOT NULL UNIQUE,          -- TLR, RP, GO, OI, PR
    name TEXT NOT NULL,
    weightage NUMERIC(5,2) NOT NULL,    -- 30.00, 30.00, 20.00, 10.00, 10.00
    filename TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.workbook_templates (code, name, weightage, filename) VALUES
    ('TLR', 'Teaching, Learning & Resources', 30.00, '1. NIRF_Engineering_Consolidated_TLR_Data_Collection.xlsx'),
    ('RP', 'Research and Professional Practice', 30.00, '2. NIRF_Engineering_RP_Research_Professional_Practice_Data_Collection.xlsx'),
    ('GO', 'Graduation Outcome', 20.00, '3. NIRF_Engineering_GO_Graduation_Outcome_Data_Collection.xlsx'),
    ('OI', 'Outreach and Inclusivity', 10.00, '4. NIRF_Engineering_OI_Outreach_Inclusivity_Data_Collection.xlsx'),
    ('PR', 'Perception', 10.00, '5. NIRF_Engineering_PR_Perception_Data_Collection.xlsx')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.template_versions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workbook_id UUID NOT NULL REFERENCES public.workbook_templates(id) ON DELETE CASCADE,
    version_tag TEXT NOT NULL,          -- e.g. "v1.0.0-master"
    storage_path TEXT NOT NULL,
    sha256_checksum TEXT NOT NULL,
    is_published BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(workbook_id, version_tag)
);

CREATE TABLE IF NOT EXISTS public.worksheet_definitions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    template_version_id UUID NOT NULL REFERENCES public.template_versions(id) ON DELETE CASCADE,
    sheet_name TEXT NOT NULL,
    sequence_order INT NOT NULL,
    dimensions TEXT NOT NULL,
    max_row INT NOT NULL,
    max_column INT NOT NULL,
    formula_count INT NOT NULL DEFAULT 0,
    merged_ranges JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(template_version_id, sheet_name)
);

CREATE TABLE IF NOT EXISTS public.formula_definitions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    worksheet_definition_id UUID NOT NULL REFERENCES public.worksheet_definitions(id) ON DELETE CASCADE,
    coordinate TEXT NOT NULL,           -- e.g. "C16"
    formula_expression TEXT NOT NULL,   -- e.g. "=SUM(F5:F800)"
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'quarantined', 'pending_correction', 'deprecated')),
    defect_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. LIVE RECORD INSTANCES & CELL VALUES
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.workbook_instances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cycle_id UUID NOT NULL REFERENCES public.assessment_cycles(id) ON DELETE CASCADE,
    workbook_template_id UUID NOT NULL REFERENCES public.workbook_templates(id),
    template_version_id UUID NOT NULL REFERENCES public.template_versions(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(cycle_id, workbook_template_id)
);

CREATE TABLE IF NOT EXISTS public.worksheet_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workbook_instance_id UUID NOT NULL REFERENCES public.workbook_instances(id) ON DELETE CASCADE,
    worksheet_definition_id UUID NOT NULL REFERENCES public.worksheet_definitions(id) ON DELETE CASCADE,
    department_id UUID REFERENCES public.departments(id) ON DELETE CASCADE,
    row_index INT NOT NULL,
    logical_key TEXT,
    revision_hash TEXT,
    created_by UUID REFERENCES public.profiles(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cell_values (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    record_id UUID NOT NULL REFERENCES public.worksheet_records(id) ON DELETE CASCADE,
    coordinate TEXT NOT NULL,
    raw_value TEXT,
    formatted_value TEXT,
    data_type TEXT NOT NULL DEFAULT 's', -- s: string, n: number, b: boolean, d: date, e: error, f: formula
    is_formula BOOLEAN NOT NULL DEFAULT false,
    formula_expression TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(record_id, coordinate)
);

-- 5. WORKFLOW, SUBMISSIONS & APPROVALS
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.submissions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cycle_id UUID NOT NULL REFERENCES public.assessment_cycles(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
    workbook_code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN (
        'NOT_STARTED', 'DRAFT', 'IN_PROGRESS', 'VALIDATION_FAILED',
        'SUBMITTED', 'UNDER_DEPARTMENT_REVIEW', 'RETURNED_FOR_CORRECTION',
        'DEPARTMENT_VERIFIED', 'UNDER_SUPER_ADMIN_REVIEW', 'SUPER_ADMIN_APPROVED',
        'LOCKED', 'REOPENED'
    )),
    current_revision INT NOT NULL DEFAULT 1,
    submitted_by UUID REFERENCES public.profiles(id),
    submitted_at TIMESTAMPTZ,
    verified_by UUID REFERENCES public.profiles(id),
    verified_at TIMESTAMPTZ,
    approved_by UUID REFERENCES public.profiles(id),
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(cycle_id, department_id, workbook_code)
);

CREATE TABLE IF NOT EXISTS public.approval_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
    from_status TEXT NOT NULL,
    to_status TEXT NOT NULL,
    action TEXT NOT NULL,
    remarks TEXT,
    acted_by UUID NOT NULL REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. SUPPORTING EVIDENCE
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.evidence_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
    record_id UUID REFERENCES public.worksheet_records(id) ON DELETE SET NULL,
    file_name TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    file_size BIGINT NOT NULL,
    mime_type TEXT NOT NULL,
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. IMPORT & EXPORT AUDIT LOGS
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.import_jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cycle_id UUID NOT NULL REFERENCES public.assessment_cycles(id),
    department_id UUID NOT NULL REFERENCES public.departments(id),
    workbook_code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'validating', 'validated', 'committed', 'failed')),
    storage_path TEXT NOT NULL,
    added_count INT DEFAULT 0,
    modified_count INT DEFAULT 0,
    rejected_count INT DEFAULT 0,
    validation_errors JSONB DEFAULT '[]'::jsonb,
    created_by UUID NOT NULL REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ip_address INET,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    payload_diff JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for performance & scale
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role_id);
CREATE INDEX IF NOT EXISTS idx_profiles_dept ON public.profiles(department_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON public.department_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_dept ON public.department_memberships(department_id);
CREATE INDEX IF NOT EXISTS idx_records_dept ON public.worksheet_records(department_id);
CREATE INDEX IF NOT EXISTS idx_cell_values_record ON public.cell_values(record_id);
CREATE INDEX IF NOT EXISTS idx_submissions_scope ON public.submissions(cycle_id, department_id, workbook_code);
CREATE INDEX IF NOT EXISTS idx_audit_created ON public.audit_logs(created_at DESC);
