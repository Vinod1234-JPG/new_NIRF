# Current blockers and limitations

Updated 2026-12-07.

The portal runs against a live Supabase project and is deployed on Vercel (https://new-nirf.vercel.app, auto-deployed from GitHub `main`). The 2026-12-05 QA pass (`QA_TEST_REPORT_2026-12-05.md`) passed 85 of 86 live checks plus the automated suite.

1. **MFA not enforced** for privileged roles (see `SECURITY.md`).
2. **In-memory rate limiter**: per serverless instance only.
3. **Open dependency advisories**: `zod`, `next`, `exceljs`, `vitest` need major upgrades (see `SECURITY.md`).
4. **Source formula issues preserved**: known circular references (`RP Summary!C16/C18`, `GO Summary!C17`) and range truncations (`TLR FSR Denominator_Locked!B5/B6`, `GO Summary!C5/C6/C8`) are documented in `FORMULA_ISSUES.md`; composite official NIRF scores stay `Unavailable` until verified inputs exist.
5. **Legacy unused file**: `src/features/portal/portal.tsx` has minor lint warnings; active routing does not use it.
6. **Git**: pushes and history rewrites need owner authorization (`AGENTS.md`).
7. **Login-page startup race**: the login card treats Supabase as "not configured" until its first session check returns. Clicking Sign In within that first second (slow network or cold server) shows a false "Supabase Auth backend is not configured" error; clicking again works. Found by the browser tests, which wait for the check.
