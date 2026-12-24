# End-to-End Test Report — NIRF Engineering Data Portal

**Date:** 24/12/2026 · **Build tested:** `main` at 6dba3eb plus the local Back-button change · **Live site:** https://new-nirf.vercel.app

## Result summary

| Suite | What it covers | Result |
|---|---|---|
| Unit + integration (Vitest) | Approval rules, roles, Excel import/export, formulas, dates, security checks | **165 / 165 passed** |
| Browser end-to-end (Playwright) | Real sign-in on every login page, then real API and page actions | **33 / 33 passed** |
| Live site, signed out | Pages, redirects, API protection, security headers | **All passed** |
| TypeScript, ESLint, production build | Code health | **Clean** |

## Approval workflow (new) — tested live in the CSE department

Run with temporary `qa-e2e-…@example.test` accounts (Faculty, Coordinator, HOD, Dean, Super Admin) on sheet `TLR_CSE › SS UG-PG Data`. Approved by the owner on 24/12/2026.

| # | Test | Result |
|---|---|---|
| 1 | Faculty submits a row → status *Waiting for Coordinator* | Pass |
| 2 | Faculty cannot approve; HOD cannot approve before the Coordinator; a Reject without a message is refused | Pass |
| 3 | Row appears in the Coordinator queue and not in the Super Admin queue | Pass |
| 4 | Approvals move it up: Coordinator → HOD → Dean → Super Admin | Pass |
| 5 | Super Admin rejects → returned to Dean with the message | Pass |
| 6 | Each holder returns it one step down: Dean → HOD → Coordinator → Faculty; Faculty cannot go lower | Pass |
| 7 | Faculty fixes the row → it restarts the full chain at the Coordinator | Pass |
| 8 | Approved through every step, including the Super Admin's final approval | Pass |
| 9 | A supporting document (PDF) follows the same chain and downloads through a signed link | Pass |
| 10 | Coordinator creates a Faculty account; only the ticked sheet is unlocked | Pass |

## Existing features (regression)

| Area | Result |
|---|---|
| Every role signs in through its own login page and lands on its dashboard | Pass |
| A HOD account is refused on the Super Admin login page | Pass |
| Signed-out visitors are sent to the login page | Pass |
| Developer sees the Super Admin Hub and All Users tab | Pass |
| Super Admin can invite; only Developer sees the Super Admin role option | Pass |
| Dean adds, edits and archives a record; edits in the table are saved everywhere | Pass |
| Super Admin downloads an Excel module export | Pass |
| Dates show as DD/MM/YYYY on every dashboard | Pass |
| College consolidated export (Super Admin, Dean); only ticked departments exported; HOD blocked | Pass |

## Live site checks (signed out)

- All 7 login pages and the home page load (HTTP 200).
- Dashboards, sheets, Evidence, Analytics and Audit Logs redirect to login (HTTP 307).
- Data APIs refuse requests without a login (HTTP 401).
- Security headers present: HSTS, Content-Security-Policy, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy.

## Test data

All temporary accounts, the test row, the test document and the ZZ-E2E test department were deleted after the run. Checked afterwards: 0 test accounts, 0 test rows, 0 test documents left. No real record was edited or deleted.

## Not covered

- Visual look of each dashboard on phones and tablets (not tested automatically).
- The full-width sheet view and Back button were type-checked and built but not clicked in a browser test.
- Load or performance testing with many users at once.
