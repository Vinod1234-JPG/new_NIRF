-- Supersedes legacy submission/approval prototype tables if present from earlier migration 00001-00003.
-- Canonical tables (nirf_departments, nirf_memberships, nirf_cycles, nirf_categories,
-- nirf_assignments, nirf_records, nirf_audit, nirf_config, nirf_evidence) in 00004-00005 remain authoritative.

DROP TABLE IF EXISTS public.approval_history CASCADE;
DROP TABLE IF EXISTS public.submissions CASCADE;
DROP FUNCTION IF EXISTS public.is_super_admin_or_developer() CASCADE;

INSERT INTO public.roles (id, name, description)
VALUES ('dean', 'Dean', 'Institution-wide read-only quality and accreditation monitoring role')
ON CONFLICT (id) DO NOTHING;
