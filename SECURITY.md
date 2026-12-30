# Security status and requirements

Updated 2026-12-06 (Developer given Super Admin powers on the owner's instruction; earlier QA pass: `QA_TEST_REPORT_2026-12-05.md`).

## Enforced in application code and the live database
- **Server-side identity**: every API route resolves the caller through Supabase Auth plus `nirf_memberships` (`identity()` in `src/features/portal/server.ts`). There are no demo logins or client-side role switches.
- **Middleware fails closed**: if the membership lookup errors, `src/middleware.ts` redirects to login instead of letting the request through.
- **Developer has Super Admin powers** (owner decision, 2026-12-06): the server maps Developer to Super Admin (`withAdminPowers()` in `src/features/portal/server.ts`), and the Developer console includes the full Super Admin Hub. Developer reads go through the service-role client (`readClientFor()`), because the database RLS has no Developer rule. Record and admin RPCs still run as the signed-in user. Developer can also create Super Admin accounts and reset Super Admin credentials (owner decision, 2026-12-06); Super Admin still cannot create Super Admin accounts, and no one can create or delete a Developer account from the portal. The Developer console's "All Users & Logins" tab (`/api/portal/users`, Developer only) lists every account with its login email, role, department, status and last sign-in. Passwords are never shown: Supabase stores only a one-way hash; the Developer can set a new password or create a reset link instead. Audit rows record the real role `developer`. Developer `cycle.create` is done in the API (the database function accepts only `super_admin`). Limitation: saves to built-in (non-custom) categories go through `nirf_save_record`, which the database still refuses for Developer; all live modules are custom.
- **Dean edits records** (owner decision 2026-12-07): `canWrite("dean")` is `true`, so Dean can add, edit, archive and import records of uploaded Excel modules for any department, like Super Admin. Dean still cannot invite or manage accounts, assignments, cycles or modules, and `ProvisioningService` refuses Dean provisioning. Built-in sheets saved by the `nirf_save_record` database function stay read-only for Dean (RLS `nirf_access` is unchanged); the API returns a clear 403 for them.
- **College consolidated export**: Dean and Super Admin (and Developer) can export one Excel per uploaded template with every department's rows in the same sheets (`operation=export-consolidated`). HOD and Coordinator get 403. Archived records are left out.
- **Super Admin (and Developer) only**: department create/edit, invite reset/delete and module allocation. HODs may still upload modules for their own department.
- **Removal archives, never deletes** (owner decision 2026-12-23): removing an Excel module or a department marks its worksheets, records and documents as archived (`src/features/portal/archive-server.ts`), disables the department's accounts, and stores the module definition in the audit log. Files stay in storage. If the module list cannot be read, the removal is refused. Dean and Super Admin can restore a module from "Removed Modules" (audit action `module.restored`). Needs migration `20261230000015`. Exception: "Delete Account" still removes a login permanently.
- **Approval enforced in the database**: `nirf_save_record` sets the approval stage itself, so calling it directly cannot create approved rows. HOD template uploads that import rows go through the same approval chain.
- **Same-origin and validation**: all POST routes check `sameOrigin()` (cross-site POST returns 403) and validate payloads with Zod. Saved custom-module number fields must be numeric (`recordSchema(category, { strictNumbers: true })`); imports keep cells verbatim.
- **Optimistic concurrency**: record updates are compare-and-swap on `revision`; a stale save returns "Revision conflict" instead of overwriting.
- **Audit log scoping**: `fetchAuditRows` filters by role exactly as the RLS policy does (HOD: own department; coordinator: own actions in own department; Developer: all rows, as Super Admin).
- **Upload limit**: workbook and module uploads are rejected with 413 above 10 MiB (`src/lib/upload-limit.ts`).
- **Formulas API** requires a signed-in member (401 otherwise).
- **Content Security Policy** (`next.config.ts`): self plus the Supabase origin, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`; `unsafe-eval` only in development.
- **Service-role key** is used only in server code (`getAdminSupabaseClient()`), never in client bundles. `.env.example` contains placeholders only.
- **Legacy `.xls` parsing** uses SheetJS 0.20.3 from the official SheetJS CDN (the npm 0.18.5 build had prototype-pollution and ReDoS advisories).
- **Rate limiting** on the portal API (429 on bursts).

## Known gaps (not yet fixed)
- **MFA is not enforced** for Super Admin / Dean / Developer. Developer now holds Super Admin powers, so MFA matters for both accounts. Supabase TOTP is available but sign-in does not require it.
- **Rate limiter is in memory**, so on Vercel it is per instance and resets on cold starts. Use a shared store (for example Upstash Redis) for a real limit.
- **Dependency advisories still open**: `zod` (high; fix requires v4), `next` (moderate; fix requires v16), `exceljs` (moderate), `vitest` (critical, development only). Each needs a major-version upgrade and its own test pass.
- **Secret rotation**: if the service-role key was ever shared outside the server, rotate it in Supabase, then update Vercel's environment variable and `.env.local`, and redeploy.
- **Root-level SQL files** are historical; `supabase/migrations/` is the source of truth.
