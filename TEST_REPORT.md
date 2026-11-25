# Actual Test & Verification Report — 25 November 2026

All results below reflect commands and headless Google Chrome browser checks executed directly after the final edits on 25 November 2026. Blocked backend gates (`Deno`, `Supabase CLI`, `Docker`, live PostgreSQL/Auth credentials) remain explicitly marked `BLOCKED` per `AGENTS.md` and `PHASE_STATUS.md`.

## Automated Checks Summary

| Check / Command | Actual Result | Scope & Evidence | Limitations / Blockers |
|---|---|---|---|
| `pnpm audit:sources` | **Passed** | Audited `5` unique workbooks, `36` sheets, `2,282` formulas (`scripts/source_audit.py`) | Runtime verification marked `BLOCKED: Deno/Supabase unavailable` |
| `pnpm test:excel` | **16/16 passed** (`19.370s`) | All 5 template round-trips, formula immutability, no capacity expansion, fail-closed restricted export refusal, DTD/entity/external-rel/path traversal checks, circular defect reproduction (`RP!C16/C18`, `GO!C17`), ExcelJS expression verification | Runs in local Python/ExcelJS harness, not Supabase Edge Deno runtime |
| `pnpm test` | **52/52 passed** across `7` files (`632ms`) | Foundation, authentication/RBAC (5 roles including read-only Dean and isolated Developer), database migration schema checks, portal configuration/diff/rollback, consolidation/analytics unavailable states, Excel/formula validation, integration tests | Pure unit/integration tests against repository services and schemas; no live PostgreSQL execution |
| `pnpm typecheck` | **Passed** (`0` errors) | `tsc --noEmit` strict TypeScript check across entire app | Static type checking only |
| `pnpm lint` | **Passed** (`0` errors) | `next lint` clean across all edited/new files (`4` pre-existing unused-var warnings in unmounted legacy `src/features/portal/portal.tsx`) | Static ESLint quality only |
| `pnpm build` | **Passed** | `next build` compiled cleanly in `6.1s`; `19/19` static pages plus `/api/portal`, `/api/portal/formulas`, `/api/portal/invite`, `/api/portal/workbook`, `/portal/[categoryId]`, `/workbooks/[code]`, and `95.7 kB` middleware | Built with placeholder `.env.local` (`https://mock-local.supabase.co`); no live DB queries |
| Deno / Supabase / Docker runtime | **BLOCKED** | Required binaries absent on `PATH` and no isolated Supabase PostgreSQL project configured | Live RLS tests, auth/MFA login E2E, and Edge Function execution not run |

## Browser Visual & Functional QA (Headless Google Chrome via CDP)

Executed against `http://localhost:3000` after all UI/UX polish edits, with screenshots archived in `artifacts/screenshots/phase-01/`.

- **Desktop (`1440×900`, `13` routes verified)**:
  - `/`, `/developer`, `/super-admin`, `/dean`, `/department-admin`, `/coordinator`, `/workbooks/TLR`, `/portal/tlr-ss-ug-pg-data`, `/analytics`, `/audit-logs`, `/evidence`, `/developer/login`, `/dean/login`
  - All returned HTTP `200`; `0` console errors; `0` uncaught JS exceptions; `0` failed network responses; `0` horizontal overflow (`scrollWidth <= 1440`); self-hosted `Plus Jakarta Sans` font applied; `#F2F4F3` Donezo canvas rendered cleanly.
  - Confirmed `/approvals` returns HTTP `404` (human approval module removed).
- **Mobile (`390×844`, `4` routes verified)**:
  - `/`, `/developer`, `/super-admin`, `/dean/login`
  - Exact `390px` fit with `0` horizontal overflow and responsive mobile header/drawer layout.
- **Interactive Checks on `/developer`**:
  - Switched cleanly to `36-Category Schema Explorer` tab and confirmed category cards/schema fields rendered.
  - Switched cleanly to `Formula Registry (2,282)` tab, verified `/api/portal/formulas` loaded `2,282` total formula count and rendered `20` paginated rows cleanly.
  - Switched `Theme & Branding` preset interactively (`forest` -> `navy` -> `forest`), verifying `data-palette` toggled cleanly on `document.documentElement`.
- **Scope Limitation**: Unauthenticated browser views only; authenticated CRUD, XLSX upload persistence into PostgreSQL, and live multi-user session tests await a connected Supabase backend.
