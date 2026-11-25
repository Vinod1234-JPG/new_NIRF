# Phase status — dashboard-first rebuild

Updated 2026-11-25. Strictly governed by `AGENTS.md`, `MASTER_BUILD_PROMPT.md`, and `DECISION_LOG.md`. Blocked backend gates are never bypassed or marked `VERIFIED_COMPLETE`.

| Phase | Scope | Status | Evidence / blocker |
|---:|---|---|---|
| 0 | Source audit & XLSX proof | BLOCKED | 16/16 local source/ExcelJS tests pass (`36` sheets, `2,282` formulas); Deno/Supabase CLI/Docker unavailable locally and package-wide restricted export scrub proof incomplete |
| 1 | Foundation & design system | IN_PROGRESS | Donezo Forest Green (`#114A38`) + configurable Navy (`#14283F`) CSS tokens, self-hosted Plus Jakarta Sans + JetBrains Mono, responsive sidebar/drawer, semantic status colors, build passes; unauthenticated live Chrome QA passed on 13 desktop (`1440px`) and 4 mobile (`390px`) routes (`artifacts/screenshots/phase-01/`) with 0 console/page/HTTP errors and 0 horizontal overflow (stays `IN_PROGRESS` until Phase 0 gate & authenticated E2E clear) |
| 2 | Database & security foundations | BLOCKED | Canonical migrations `000004`, `000005`, `000006` written and schema-tested (`6/6`), but no isolated PostgreSQL/Supabase instance is connected to replay migrations or run live RLS isolation tests |
| 3 | Auth & five role routes | IN_PROGRESS | Dedicated `/developer/login`, `/super-admin/login`, `/dean/login`, `/department-admin/login`, `/coordinator/login` and server role checks implemented without demo credentials; live Supabase Auth + MFA E2E blocked on backend credentials |
| 4 | Developer configuration | IN_PROGRESS | `/developer` rebuilt with 36-category schema explorer, 2,282 formula registry explorer (`/api/portal/formulas`), theme preset switcher, config diff preview, and `/api/portal` `config.publish`; live DB persistence blocked on Supabase |
| 5 | Super Admin + Dean | IN_PROGRESS | Shared `InstitutionalDashboardHub` enforces identical queries/calculations for Dean (read-only) and Super Admin; live DB CRUD & parity browser test blocked on Supabase |
| 6 | HOD + Coordinator | IN_PROGRESS | Department-scoped HOD/Coordinator hubs & `/api/portal/invite` wired cleanly without approval gates; live DB isolation test blocked on Supabase |
| 7 | All source categories & forms | IN_PROGRESS | `CategoryModuleWorkspace` (`/workbooks/[code]` & `/portal/[categoryId]`) driven by all 36 `catalog.json` schemas (`24` fields in Faculty Master, etc.) + Zod validation; live DB persistence blocked on Supabase |
| 8 | Import/export | IN_PROGRESS | `/api/portal/workbook` implements staged schema/capacity/department XLSX validation and fail-closed restricted export; Deno Edge execution & package leakage proof incomplete |
| 9 | Calculations | BLOCKED | 2,282 formulas audited; `CalculationEngine` isolates circular defects (`RP!C16/C18`, `GO!C17`) and displays honest unavailable states; full runtime evaluation pending |
| 10 | Audit/evidence/history | IN_PROGRESS | Legacy `WorkflowService` and `/approvals` deleted; `/audit-logs` and `/evidence` wired to server endpoints with honest empty states; live DB verification blocked |
| 11 | Analytics & visualization | IN_PROGRESS | `/analytics` and module distributions use Recharts + accessible tables with zero fabricated scores; live query verification pending Supabase |
| 12 | Security, performance & recovery | NOT_STARTED | Depends on live Supabase/Staging verification |
| 13 | Complete system E2E | NOT_STARTED | Depends on Phases 0–12 |
| 14 | Deployment | NOT_STARTED | No staging/production deployment performed; requires explicit authorization |
