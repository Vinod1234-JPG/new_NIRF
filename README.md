# NIRF Engineering Data Visualization & Management Portal
**Maharaja Institute of Technology Mysore (MIT Mysore)**

Institutional platform centralizing data collection, structured web entry, original-format Excel import/export, role-scoped dashboards, and activity logs across all 5 official NIRF Engineering modules (**TLR, RP, GO, OI, PR**).

> **Build & Environment Status**: Live on Supabase and Vercel (https://new-nirf.vercel.app, deployed from GitHub `main`). Latest QA: [`QA_TEST_REPORT_2026-12-05.md`](./QA_TEST_REPORT_2026-12-05.md). Security posture and open gaps: [`SECURITY.md`](./SECURITY.md) and [`KNOWN_ISSUES.md`](./KNOWN_ISSUES.md).

---

## Five Dedicated Role Portals & Access Boundaries

| Role | Login Route | Workspace Route | Access Boundary |
|---|---|---|---|
| **Super Admin** | `/super-admin/login` | `/super-admin` | Institutional analytics, department management, HOD/Dean/Coordinator invitations, exact-template institutional exports |
| **Dean** | `/dean/login` | `/dean` | Institution-wide view; edits records of any department; college consolidated Excel export |
| **Department Admin (HOD)** | `/department-admin/login` | `/department-admin` | Department-scoped analytics, multi-coordinator provisioning, category assignments, record management |
| **NIRF Coordinator** | `/coordinator/login` | `/coordinator` | Guided web forms, staged XLSX import, record editing, and supporting evidence for HOD-assigned categories |
| **Developer** | `/developer/login` | `/developer` | Theme/branding studio, 36-category schema explorer, 2,282-formula registry (`/api/portal/formulas`), zero default institutional record access |

Additional shared routes: `/auth/login`, `/workbooks/[code]`, `/portal/[categoryId]`, `/analytics`, `/evidence`, `/audit-logs`.

---

## Design System & UX Architecture

- **Donezo Forest Default Palette**: `#114A38` primary forest green, `#0C3628` dark forest hover, `#1E7E5F` accent green, `#F2F4F3` canvas, `#FFFFFF` cards, `#121926` primary ink, `#697586` / `#525E70` muted inks, `#E8ECE9` borders (`#14283F` Navy preset configurable in `/developer`).
- **Self-Hosted Typography**: `Plus_Jakarta_Sans` and `JetBrains_Mono` via `next/font/google`, tabular numerals (`tabular-nums`), skip-link navigation, accessible chart tables, and `prefers-reduced-motion` support.
- **Strict Prompt Compliance**:
  - **No Embedded Spreadsheet Editor**: Uses schema-driven React tables, Recharts analytics, and Zod-validated web forms.
  - **No Human Approval Workflow**: Authorized edits and validated XLSX imports commit directly with append-only audit logs.
  - **Immutable Original Workbooks**: All 5 original Excel templates under `References/Excels/` (`36` sheets, `2,282` audited formula cells) remain unmodified; composite scores show honest `Unavailable` states rather than synthetic metrics.

---

## Local Commands

```bash
pnpm install        # Install dependencies
pnpm dev            # Start Next.js development server on http://localhost:3000
pnpm audit:sources  # Run Python source workbook & formula registry audit
pnpm test:excel     # Run 16 Excel fidelity & safety tests
pnpm test           # Run Vitest unit & integration suites
pnpm test:e2e       # Browser login tests (Playwright); needs `pnpm build` and Supabase keys in .env.local
pnpm typecheck      # Run TypeScript strict type checking
pnpm lint           # Run Next.js ESLint checks
pnpm build          # Run production Next.js build
```

### Browser tests (Playwright)

`tests/e2e` signs in through every role's real login page (Developer, Super Admin, Dean, HOD, Coordinator), checks each dashboard, the Developer's Super Admin Hub and All Users tab, Dean record add/edit/archive, college consolidated export (Super Admin and Dean, HOD refused), DD/MM/YYYY dates, wrong-portal refusal, signed-out redirects and an Excel export. Setup creates temporary `qa-e2e-*@example.test` accounts and a `ZZ-E2E-*` department in Supabase; teardown deletes them (also cleaning up after a crashed run).

Run locally: `pnpm build`, then `pnpm test:e2e` (first time: `pnpm exec playwright install chromium`). Set `E2E_BASE_URL` to test an already running site.

In CI the `e2e` job runs after `verify` once these GitHub repository secrets exist: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. Without them it skips itself.
