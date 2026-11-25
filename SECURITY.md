# Security status and requirements

Updated 2026-11-25.

## Enforced in Application Code & Migrations
- **Zero Client-Side Role Spoofing**: Removed demo/default credentials, 1-click demo login buttons, and the UI role-switcher dropdown. Authentication relies on Supabase Auth (`signInWithPassword`, TOTP MFA for privileged roles, password reset) and server membership lookups via `/api/portal?action=session` (`identity()` in `src/features/portal/server.ts`).
- **Developer Separation**: `AuthService` restricts Developer strictly to `/developer`; `ProvisioningService` denies institutional user creation by Developer; `/api/portal` denies institutional record/overview queries for Developer (`403` / empty).
- **Dean Read-Only Enforcement**: `AuthService.canMutateRecords("dean")` returns `false`; `nirf_access` in `20261124000004_dashboard_portal.sql` denies writes (`not writing and nirf_role()='dean'`).
- **Same-Origin & Input Validation**: All POST routes verify `sameOrigin()`, parse request payloads with Zod (`recordSchema(category)` built dynamically from `catalog.json`), block raw writes to `computed` Excel cells, and pass `p_revision` for optimistic concurrency.
- **Fail-Closed Scoped Export**: `/api/portal/workbook` and `ExcelEngine.exportScopedWorkbook` reject restricted department exports (`422`) until package-wide OOXML scrubbing is verified, preventing cross-department leakage through shared strings or cached formula values.
- **Service Role Boundary**: `SUPABASE_SERVICE_ROLE_KEY` is used strictly server-side inside `/api/portal/invite` and never exposed in client bundles.

## Remaining Environment Blockers
- Live Supabase RLS, Storage (`nirf-evidence`), and Auth MFA verification cannot execute until real Supabase project credentials and migrations `000004`–`000006` are applied to an isolated staging/development instance.
