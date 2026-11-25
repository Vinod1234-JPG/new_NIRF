# Existing application audit

Baseline commit: a21806de77ea014413d81c7749a7e93fcdc42b8c. Owner confirmed this repository as the build target. No deployment was inspected.

| Component | Observed implementation | Disposition |
|---|---|---|
| Next.js/React/TypeScript and UI primitives | Existing application and reusable components | Retain after phase 1 verification |
| src/context/platform-context.tsx | Sample records, client role switching, synthetic score increments, in-memory data/audit actions | Replace with authorized backend queries/mutations |
| src/app/auth/login/page.tsx and middleware.ts | Role switching and cookie-presence check; no verified role session contract | Replace in phase 3; add Dean and five logins |
| SpreadsheetViewer | Capped 40×12 grid, sample data, success-only save notification, new-workbook export | Replace with category dashboards and forms in phase 7 |
| ExcelEngine | First-sheet import and assumed column-B ownership; regenerated exports | Replace with source-specific bounded backend implementation |
| CalculationEngine | Composite/median helpers and known-defect detection | Retain only independently tested mathematical primitives; no proof of full formula execution |
| SQL policies | Broad developer privileges, role-insensitive assignments/submission writes; no Storage policies found | Redesign under phase 2; test actual database behavior |
| Workflow service and approvals | Human verification and approval state machine | Superseded; remove through verified migration/application work |
| Test suite | 58 passing helper/text tests, including old approval semantics | Baseline only; not current product acceptance or real E2E |
| Existing docs | Unsupported all-phase completion and production-ready claims | Replaced by current evidence and blocked status |

No application behavior was rewritten during source-audit work. No database migration was applied. The existing application remains incompatible with the latest specification and is not release-ready.
