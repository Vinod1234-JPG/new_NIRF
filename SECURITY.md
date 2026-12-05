# Security status and requirements

Updated 2026-12-05 (after the senior QA pass; see `QA_TEST_REPORT_2026-12-05.md`).

## Enforced in application code and the live database
- **Server-side identity**: every API route resolves the caller through Supabase Auth plus `nirf_memberships` (`identity()` in `src/features/portal/server.ts`). There are no demo logins or client-side role switches.
- **Middleware fails closed**: if the membership lookup errors, `src/middleware.ts` redirects to login instead of letting the request through.
- **Developer separation**: Developer is limited to `/developer` and cannot read or write institutional records or provision institutional users.
- **Dean is read-only**: `canWrite("dean")` is `false`; the API has no Dean write paths (records, assignments, member enable/disable, dedupe, cycle creation) and `ProvisioningService` refuses Dean provisioning. RLS (`nirf_access`) also denies Dean writes.
- **Super Admin only**: department create/edit, invite reset/delete and module allocation. HODs may still upload modules for their own department.
- **Same-origin and validation**: all POST routes check `sameOrigin()` (cross-site POST returns 403) and validate payloads with Zod. Saved custom-module number fields must be numeric (`recordSchema(category, { strictNumbers: true })`); imports keep cells verbatim.
- **Optimistic concurrency**: record updates are compare-and-swap on `revision`; a stale save returns "Revision conflict" instead of overwriting.
- **Audit log scoping**: `fetchAuditRows` filters by role exactly as the RLS policy does (HOD: own department; coordinator: own actions in own department; Developer: developer rows only).
- **Upload limit**: workbook and module uploads are rejected with 413 above 10 MiB (`src/lib/upload-limit.ts`).
- **Formulas API** requires a signed-in member (401 otherwise).
- **Content Security Policy** (`next.config.ts`): self plus the Supabase origin, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`; `unsafe-eval` only in development.
- **Service-role key** is used only in server code (`getAdminSupabaseClient()`), never in client bundles. `.env.example` contains placeholders only.
- **Legacy `.xls` parsing** uses SheetJS 0.20.3 from the official SheetJS CDN (the npm 0.18.5 build had prototype-pollution and ReDoS advisories).
- **Rate limiting** on the portal API (429 on bursts).

## Known gaps (not yet fixed)
- **MFA is not enforced** for Super Admin / Dean / Developer. Supabase TOTP is available but sign-in does not require it.
- **Rate limiter is in memory**, so on Vercel it is per instance and resets on cold starts. Use a shared store (for example Upstash Redis) for a real limit.
- **Dependency advisories still open**: `zod` (high; fix requires v4), `next` (moderate; fix requires v16), `exceljs` (moderate), `vitest` (critical, development only). Each needs a major-version upgrade and its own test pass.
- **Secret rotation**: if the service-role key was ever shared outside the server, rotate it in Supabase, then update Vercel's environment variable and `.env.local`, and redeploy.
- **Root-level SQL files** are historical; `supabase/migrations/` is the source of truth.
