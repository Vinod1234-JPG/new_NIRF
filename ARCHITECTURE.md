# Target architecture

Updated 2026-11-25.

One Next.js 15 App Router + strict TypeScript application (`pnpm`, Tailwind CSS, Recharts, Zod, ExcelJS, `@supabase/ssr`) backed by Supabase PostgreSQL, Auth, private Storage, and server API handlers (`/api/portal`, `/api/portal/formulas`, `/api/portal/invite`, `/api/portal/workbook`).

- **Canonical Schema & Catalog**: All 5 original Excel workbooks (`36` sheets, `2,282` formulas) are inventoried in `src/features/portal/catalog.json` and seeded via `20261124000005_source_categories.sql`. Legacy approval/spreadsheet artifacts (`SpreadsheetViewer`, `WorkflowService`, `/approvals`) have been removed cleanly.
- **Shared Auth & Scoped State**: `PlatformContext` queries `/api/portal?action=session` and renders genuine unauthenticated/empty/unavailable states when no verified Supabase session exists, instead of mock client records.
- **Shared Institutional Read Contract**: Both `/super-admin` and `/dean` mount `InstitutionalDashboardHub`, guaranteeing identical analytics, filters, module breakdown counts, and calculation availability indicators for Super Admin and Dean.
- **Workbook Processing**: `/api/portal/workbook` handles bounded server-side XLSX import validation/commit and exact-template institutional export from immutable `References/Excels/`. Deno Edge migration/benchmarking remains gated on Deno/Supabase runtime availability (see `docs/phases/00.md`).
