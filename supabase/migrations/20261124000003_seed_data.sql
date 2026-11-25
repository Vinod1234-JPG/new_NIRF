-- ==============================================================================
-- NIRF ENGINEERING DATA MANAGEMENT PORTAL
-- MIGRATION 03: Synthetic Institutional Seed Data
-- ==============================================================================

-- 1. DEPARTMENTS
INSERT INTO public.departments (id, code, name, is_active) VALUES
    ('d1111111-1111-1111-1111-111111111111', 'CSE', 'Computer Science and Engineering', true),
    ('d2222222-2222-2222-2222-222222222222', 'ECE', 'Electronics and Communication Engineering', true),
    ('d3333333-3333-3333-3333-333333333333', 'ME', 'Mechanical Engineering', true),
    ('d4444444-4444-4444-4444-444444444444', 'CIVIL', 'Civil Engineering', true),
    ('d5555555-5555-5555-5555-555555555555', 'AI_DS', 'Artificial Intelligence and Data Science', true),
    ('d6666666-6666-6666-6666-666666666666', 'IS', 'Information Science and Engineering', true)
ON CONFLICT (code) DO NOTHING;

-- 2. ASSESSMENT CYCLES
INSERT INTO public.assessment_cycles (id, name, nirf_year, academic_year, financial_year, status, cutoff_date, submission_deadline) VALUES
    ('a1111111-1111-1111-1111-111111111111', 'NIRF 2026 Institutional Assessment', 2026, '2024-25', '2024-25', 'active', '2026-12-31', '2027-01-15 23:59:59+05:30')
ON CONFLICT (name) DO NOTHING;

-- 3. SYNTHETIC PROFILES FOR DEVELOPMENT & TESTING
INSERT INTO public.profiles (id, email, full_name, role_id, department_id, is_active) VALUES
    ('u1111111-1111-1111-1111-111111111111', 'developer@mitmysore.ac.in', 'Lead Platform Developer', 'developer', NULL, true),
    ('u2222222-2222-2222-2222-222222222222', 'super.admin@mitmysore.ac.in', 'Dr. NIRF Convener (Super Admin)', 'super_admin', NULL, true),
    ('u3333333-3333-3333-3333-333333333333', 'cse.hod@mitmysore.ac.in', 'Dr. CSE HOD (Department Admin)', 'department_admin', 'd1111111-1111-1111-1111-111111111111', true),
    ('u4444444-4444-4444-4444-444444444444', 'cse.coordinator@mitmysore.ac.in', 'Prof. CSE NIRF Coordinator', 'coordinator', 'd1111111-1111-1111-1111-111111111111', true),
    ('u5555555-5555-5555-5555-555555555555', 'ece.hod@mitmysore.ac.in', 'Dr. ECE HOD (Department Admin)', 'department_admin', 'd2222222-2222-2222-2222-222222222222', true),
    ('u6666666-6666-6666-6666-666666666666', 'ece.coordinator@mitmysore.ac.in', 'Prof. ECE NIRF Coordinator', 'coordinator', 'd2222222-2222-2222-2222-222222222222', true)
ON CONFLICT (email) DO NOTHING;

-- 4. DEPARTMENT MEMBERSHIPS
INSERT INTO public.department_memberships (user_id, department_id, role_id) VALUES
    ('u3333333-3333-3333-3333-333333333333', 'd1111111-1111-1111-1111-111111111111', 'department_admin'),
    ('u4444444-4444-4444-4444-444444444444', 'd1111111-1111-1111-1111-111111111111', 'coordinator'),
    ('u5555555-5555-5555-5555-555555555555', 'd2222222-2222-2222-2222-222222222222', 'department_admin'),
    ('u6666666-6666-6666-6666-666666666666', 'd2222222-2222-2222-2222-222222222222', 'coordinator')
ON CONFLICT (user_id, department_id, role_id) DO NOTHING;
