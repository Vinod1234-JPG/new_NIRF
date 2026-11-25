# Dashboard and form design specification

Updated 2026-11-25 — implemented across active Next.js shell, role portals, and 36-category views.

- **Typography**: Self-hosted `Plus Jakarta Sans` (400–800) and `JetBrains Mono` via `next/font/google` in `src/app/layout.tsx`; `tabular-nums` for metrics and table figures; `14px` base body copy; minimum `12px` labels (no sub-10px illegible labels).
- **Color Tokens & Presets**:
  - Default **Forest Green** (`data-palette="forest"`): Primary `#114A38`, Dark `#0C3628`, Accent `#1E7E5F`, Canvas `#F2F4F3`, Card `#FFFFFF`, Text `#121926`, Secondary `#4B5565`, Muted `#525E70`, Border `#E8ECE9`.
  - Configurable **Institutional Navy & Teal** (`data-palette="navy"`): Primary `#14283F`, Dark `#0D1D30`, Accent `#087F82`, Canvas `#F2F5F8`, Border `#DDE5EE`, toggleable live in Developer Console (`configuration-store.ts`) and persisted via `nirf_config`.
  - Accessible semantic tokens (`semantic-success` `#147650`, `semantic-warning` `#9A5B06`, `semantic-error` `#B91C1C`) configured in `tailwind.config.ts`.
- **Shared App Shell**: Collapsible desktop sidebar, responsive mobile drawer with scrim, top breadcrumbs, global category search (`⌘F`) across all 36 categories, scoped cycle/department selectors, honest system-status popover, real authenticated sign-out / portal login CTA (no client role-switcher), skip-to-content link, and `prefers-reduced-motion` support.
- **Role Flows & Parity**: Five dedicated split-panel login routes (`/developer/login`, `/super-admin/login`, `/dean/login`, `/department-admin/login`, `/coordinator/login`) backed by Supabase Auth + AAL2 MFA check. Dean and Super Admin share `InstitutionalDashboardHub` identically, with mutation controls absent for Dean.
- **No Spreadsheet Editor / No Approval Workflow**: `SpreadsheetViewer`, `WorkflowService`, and `/approvals` have been removed. All 36 exact sheets from `catalog.json` map to Guidance (`Read Me`), Read-Only Analytical Summaries, or Record Management Tables + Structured Forms + Recharts Distributions + Accessible Tables.
- **Honest States**: Unauthenticated, empty-database, unavailable-calculation, error, conflict, and saved states remain visually distinct with zero fabricated sample metrics.
