# Current blockers and limitations

Updated 2026-11-25.

1. **Phase 0 Backend & Runtime Blocker**: Deno, Supabase CLI, and Docker are not installed on PATH in this environment, and `.env.local` points to `https://mock-local.supabase.co`. No live PostgreSQL database replay, Supabase Auth MFA enrollment, private Storage upload, or Supabase Edge execution has been run.
2. **Restricted Department Export Security Gate**: `ExcelEngine.exportScopedWorkbook` and `/api/portal/workbook` intentionally fail closed (HTTP 422 / error) on departmental exports until a complete package-wide OOXML scrubbing proof covers shared strings, formulas, cached values, comments, and embedded parts. Institutional exports (`super_admin` / `dean`) read the immutable original templates from `References/Excels/`.
3. **Database Migrations 000004–000006 Not Applied**: Canonical dashboard-first migrations (`20261124000004_dashboard_portal.sql`, `20261124000005_source_categories.sql`, `20261125000006_decommission_legacy_workflow.sql`) exist in `supabase/migrations/`, but remain unapplied until a real Supabase project is connected.
4. **Source Formula Issues Preserved Immutable**: Known circular references (`RP Summary!C16/C18`, `GO Summary!C17`) and range truncations (`TLR FSR Denominator_Locked!B5/B6`, `GO Summary!C5/C6/C8`) remain quarantined/documented in `FORMULA_ISSUES.md`; composite official NIRF scores remain `Unavailable` until verified evaluation and external perception inputs are supplied.
5. **Legacy Unused File**: `src/features/portal/portal.tsx` contains minor pre-existing lint warnings for unused icon imports; active routing uses `CategoryModuleWorkspace`, `InstitutionalDashboardHub`, `DepartmentAdminHub`, `CoordinatorWorkspace`, and `DeveloperConsole`.
6. **Git Metadata Constraint**: Local commits succeed on `main`, while remote pushes require explicit owner authorization (`AGENTS.md`).
