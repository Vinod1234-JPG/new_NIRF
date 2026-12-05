# QA Test Report — 5 December 2026

## Update: fixes applied and retested (same day)

All 7 failures below were fixed, and the full live suite was run again on a fresh production build: **85 of 86 pass**. The one miss was the rate-limit check, and it was a test-timing artifact. The one-by-one requests took longer than the 60-second window. A burst of 140 requests inside 7 seconds got 63 × 429, so the limit works. Automated tests: **100 / 100 pass**; typecheck and lint are clean.

| Failure | Fix | Retest |
|---|---|---|
| Simultaneous edits overwrite each other | Update is now compare-and-swap on `revision` (`custom-modules-server.ts`) | 5 simultaneous edits → 1 saved, 4 × 409 |
| Dean could write | Dean removed from every write path: record save/import, departments, cycles, invites, member enable/disable/delete, assignments, dedupe, module upload; UI write buttons hidden for Dean | Save, department create and member disable → 403; Dean still reads overview |
| Text accepted in number columns | Web-form saves reject non-numbers in uploaded-module number columns (blank, `1,20,000`, `45%`, `NA`, `-` still allowed). Excel imports still keep cells exactly as in the workbook (owner's earlier decision) | `"not-a-number"` → 400 with a clear message |
| Super Admin / Dean dashboard ~9.5 s | The audit-log query (8.3 s, RLS policy calls `nirf_role()` per row) now reads with the server key and applies the same role filters explicitly. Per-stage `Server-Timing` added to the workspace response | Super Admin 1.7 s median (was 9.5 s); Dean 1.2 s |
| Upload > 10 MB → 500 | `src/lib/upload-limit.ts` returns 413 with a clear message (workbook and module upload routes) | 11 MB → 413 |
| `/api/portal/formulas` public | Requires a signed-in member | 401 without login |
| No Content-Security-Policy | CSP added in `next.config.ts` (self + Supabase only; inline scripts still allowed because pages are prerendered) | Public pages load in a browser with no console errors |

Also changed:
- Page guard (middleware) now fails closed if the membership lookup errors.
- Real keys removed from `.env.example`. **The old service-role key is still in git history on GitHub and must be rotated in Supabase.**

The portal was tested as a production build (`next build` + `next start` on localhost:3100) against the live Supabase project.
Test data used a department `ZZ-QA-TEST`, a cycle `ZZ-QA-TEST Cycle`, and four temporary accounts (`qa-superadmin`, `qa-hod`, `qa-coord`, `qa-dean` @example.test).
All of it was deleted afterwards. The table counts matched the baseline taken before testing. The only differences were real changes made by an HOD during the test window: 1 new coordinator, 12 assignments and 2 audit rows. Those were left alone.

## Summary

| Suite | Checks | Pass | Fail |
|---|---:|---:|---:|
| Automated tests (vitest), typecheck, lint, build | 93 tests + 3 tools | all | 0 |
| Security probes without login (API, pages, CSRF, headers) | 32 | 30 | 2 |
| Live workflows: department, cycle, HOD, coordinator, Dean, records, audit | 52 | 46 | 6 |
| Excel export / import / upload safety | 21 | 20 | 1 |
| Speed, concurrency, rate limiting | 13 | 11 | 2 (overlap with above) |

## Failures, most serious first

1. **Simultaneous edits overwrite each other (lost updates).** When 5 users saved the same record at the same moment with the same revision, all 5 got "saved" and the last one won silently. Sequential stale saves *are* rejected. The cause is in `savePortalRecordServer` (`src/features/portal/custom-modules-server.ts`): it reads the revision, compares it, then updates by `id` only. The compare and the write are not atomic. Fix: add `.eq("revision", revision)` to the update and treat "0 rows updated" as a conflict.
2. **Dean is not read-only.** Dean could save a record, create a department and disable a coordinator. The owner's decision is that Dean is read-only. The API grants these through the service-role key: Dean save paths in `src/app/api/portal/route.ts` and `workbook/route.ts`, `cycle.create`, `member.enable/disable`, `assignment.sync`, `dedupe`, and the `departments` and `invite` routes.
3. **Numeric columns accept text.** `"not-a-number"` was saved into *Approved Intake (NT)* and appears in exports. For uploaded (custom) modules, `recordSchema` (`src/features/portal/model.ts`) allows any string for number fields. Formula evaluation did not crash, but totals will be wrong.
4. **Super Admin and Dean dashboards are slow.** The workspace takes about 9.5 s (median of 4 runs, max 9.9 s). HOD takes 1.4 s and Coordinator 1.5 s. It loads 80 modules and 537 categories in one request.
5. **Upload over 10 MB returns HTTP 500** ("Failed to parse body as FormData") instead of a clear "file too large" message.
6. **`/api/portal/formulas` is public.** It returns the formula registry without login.
7. **No Content-Security-Policy header.** The other security headers are present.

## What passed (highlights)

- **Departments:** create, rename, duplicate code (any case) rejected, invalid characters and short names rejected.
- **Cycles:** create; duplicate rejected.
- **HOD creation:** created by Super Admin, signs in with correct role and department; duplicate email rejected; HOD without department rejected with no orphan login left behind.
- **HOD limits:** can create coordinators only in their own department. Cannot create a Dean, department or cycle, and cannot disable a Super Admin or Dean. Sees only their own department and members.
- **Coordinator:** saves only in assigned categories; cannot see another department's data; cannot list or create members.
- **Disable and enable:** a disabled account loses access immediately, and re-enabling restores it.
- **Records:** values saved exactly (including Unicode and quotes); update increments the revision; delete is a soft delete; HOD cannot write into another department; every write appears in the audit log.
- **Excel export:** saved and updated values appear in the right row; deleted rows are excluded; no other department's rows; the module export keeps 535 formulas; the coordinator export is a blank template.
- **Excel import:** preview, then commit; new row saved under the right department; re-importing the same file twice creates no duplicates; the imported row appears in the next export.
- **Upload safety:** fake `.xlsx` (HTML) rejected with 422; `.exe` rejected; a 60,000-row file is rejected for exceeding template capacity without crashing.
- **Stability:** 20 parallel overview requests succeeded; 10 parallel mixed-role dashboard loads succeeded; 15 parallel record creates all saved; write rate limit triggers at request 121 per minute.
- **No login:** all 13 data actions and 5 write routes return 401; all 10 protected pages redirect to the correct login; cross-site POST is blocked with 403; `?next=//evil` open redirect is not followed.

## Not tested

- Real browser click-through of each screen (API-level only).
- MFA: no enrollment flow exists.
- Developer role: no test account was created.
- Evidence file uploads.
- Load beyond about 20 concurrent requests.

## Still open from the earlier code review

- The service-role key is committed in `.env.example` and pushed to GitHub. **Rotate it in Supabase.**
- Vulnerable dependencies: `xlsx` 0.18.5 (high, no npm fix), `zod` (high), `next` (moderate), `exceljs` (moderate), `vitest` (critical, dev only).
