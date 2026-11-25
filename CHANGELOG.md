# Changelog

## 2026-11-25 — Dashboard-first UI/UX overhaul & prompt reconciliation

- Realigned visual design to Donezo Forest Green (`#114A38` / `#0C3628` / `#1E7E5F` / `#F2F4F3` / `#FFFFFF`) with configurable Institutional Navy (`#14283F`) preset via CSS variables (`data-palette`), self-hosted `Plus Jakarta Sans` + `JetBrains Mono` via `next/font/google`, restored semantic color tokens, `tabular-nums`, accessible focus rings, mobile drawer navigation, and reduced-motion support.
- Rebuilt `/developer` (`DeveloperConsole`) with system readiness diagnostics, 36-category `catalog.json` field/schema explorer, searchable 2,282-formula registry backed by `/api/portal/formulas`, theme/branding studio with diff preview, and system audit tab.
- Replaced simplified category schemas and legacy spreadsheet/approval code: deleted `SpreadsheetViewer`, `WorkflowService`, and `/approvals`; rewrote `CategoryModuleWorkspace` (`/workbooks/[code]` & `/portal/[categoryId]`) to dynamically generate records tables, Recharts distributions + accessible tables, Record Detail modals, and full-field Add/Edit forms from all 36 `catalog.json` definitions.
- Built server routes `/api/portal/formulas`, `/api/portal/invite`, and `/api/portal/workbook`; non-blocking Supabase session detection in `server.ts` and `middleware.ts`.
- Eliminated client role-switching spoof dropdown, prefilled credentials, 1-click demo login buttons, hardcoded faculty/student records, and fabricated scores from `PlatformContext`, `RoleLoginCard`, `/super-admin`, `/dean`, `/department-admin`, `/coordinator`, `/analytics`, `/audit-logs`, `/evidence`, and `/`.
- Restored honest `BLOCKED` / `IN_PROGRESS` phase statuses in `PHASE_STATUS.md` and documented backend environment blockers in `KNOWN_ISSUES.md`.

## 2026-11-24 — Dashboard-first source audit

Adopted the owner-provided master prompt and confirmed existing repository. Established source inventory (`source_audit.py`), address-level formula registry (`2,282` cells), canonical SQL draft migrations (`000004`–`000005`), and source round-trip proof.
