# Changelog

## 2027-01-02 — Fonts are part of the project

- The four fonts are in `src/assets/fonts` instead of being fetched from Google Fonts during every build, which fails when Google cannot be reached. The pages use the same font files as before.

## 2027-01-01 — Boxes for official NIRF scores

- The TLR, RP, GO and OI summary pages have an "Official NIRF Scores" section for the values that only NIRF or the central office gives (`src/features/portal/official-scores.ts`). The OI scores could not be entered in the portal before, so the OI total always stayed empty.
- Coordinators with the sheet, HOD, Dean and Super Admin can enter them. They follow the normal approval steps and are kept in the history. Values above the highest mark are refused.
- Downloads have the scores in the template's own boxes. A number that was typed into the uploaded workbook itself (TLR required faculty count) is not repeated in the download, because the portal does not count it.

## 2026-12-30 — Archive instead of delete; approval bypasses closed

- Removing a module, "Archive All" and removing a department now archive data instead of deleting it. Removing the last module no longer clears the whole database, and a failed read of the module list stops the removal.
- "Removed Modules" (Dean and Super Admin) restores a removed module with its worksheets, records and documents. Rows archived before the removal stay archived; approval stages are unchanged.
- Creating a department with an archived department's code brings that department back.
- Rows imported by an HOD template upload start at the Dean's approval step instead of being approved.
- Templates downloaded by Faculty and Coordinators are always blank: anything typed into the uploaded workbook is cleared, while headings, format, dropdowns and formulas stay (`src/lib/excel/blank-template.ts`).
- Dashboard formulas count every department's rows (rows of different departments with the same Excel row number no longer hide each other) and rows typed in the portal, and blank cells no longer shift SUMIF/SUMIFS/COUNTIFS/MEDIANIFS.
- Totals count every saved row of a data sheet, also where the template's formula stops early (SS PhD Data was counted up to row 13, SS UG-PG Data up to row 22, GPH up to row 304). The workbook templates are unchanged.
- A dashboard sheet downloaded as a Faculty template no longer shows #REF! or #VALUE!: the sheets its formulas read are included as empty hidden sheets.
- Dashboard and summary sheets tell people not to fill them and link to the sheets to fill. (The notice did not appear in the first release because the browser was not told which sheets calculate; fixed.)
- Faculty see only the sheets they fill. Dashboard and summary sheets are worked out by the portal and shown under "Calculated Results", with a download that holds plain values and nothing from the data sheets behind them.
- A dashboard or summary sheet turns blue ("Calculated") by itself once every data sheet it reads has rows. Until then it stays red and names the empty sheets.
- Its page shows the calculated values in one list instead of "No Records Imported or Added Yet". Entries typed for official scores are still listed when there are any.
- Faculty can open the dashboard and summary sheets of their modules to view and download the results. They cannot add, import or export records there; the server refuses it too.
- Every row has a Remove button next to Details. The row is archived, not erased, and can be restored. Rows with wrongly typed values, which could not be archived before, can be removed too.
- "Export Official Data" downloads the entered rows with the calculated values as an Excel file: approved rows for the Super Admin, the assigned sheets for a Coordinator.
- A Coordinator's calculation sheets count every sheet of the department, also those assigned to somebody else.
- Known mistakes in the official template formulas are put right in the portal's calculation (`src/formula-engine/template-corrections.ts`): GO Nphd, RP funding and consultancy per faculty, the TLR FSR score, and the OI WD score, total and weighted value. The results page says where. Downloaded Excel files have the corrected formulas too (`src/lib/excel/template-formulas.ts`), their totals read every row, and the median salary works in Excel. The uploaded workbooks and official templates are only read, never changed.
- FRQ Faculty Base: the student and available-faculty columns can be filled again; the template had their formulas one column too far to the left.
- A median salary with no counted row says so instead of showing 0.
- One sheet can be assigned to only one Faculty member per department, checked on the server for Unlock Sheets and for new accounts. Earlier double assignments are kept and pointed out to the Coordinator and HOD.
- Saving Unlock Sheets no longer removes sheets that the person saving cannot manage.
- The official f(BC) and f(BO) values filled in under the FRU table are imported, so the FRU score calculates.
- `nirf_save_record` sets the approval stage inside the database.
- Run migration `20261230000015_archive_and_enforced_approval.sql` before deploying.

## 2026-11-25 — Dashboard-first UI/UX overhaul & prompt reconciliation

- Realigned visual design to Donezo Forest Green (`#114A38` / `#0C3628` / `#1E7E5F` / `#F2F4F3` / `#FFFFFF`) with configurable Institutional Navy (`#14283F`) preset via CSS variables (`data-palette`), self-hosted `Plus Jakarta Sans` + `JetBrains Mono` via `next/font/google`, restored semantic color tokens, `tabular-nums`, accessible focus rings, mobile drawer navigation, and reduced-motion support.
- Rebuilt `/developer` (`DeveloperConsole`) with system readiness diagnostics, 36-category `catalog.json` field/schema explorer, searchable 2,282-formula registry backed by `/api/portal/formulas`, theme/branding studio with diff preview, and system audit tab.
- Replaced simplified category schemas and legacy spreadsheet/approval code: deleted `SpreadsheetViewer`, `WorkflowService`, and `/approvals`; rewrote `CategoryModuleWorkspace` (`/workbooks/[code]` & `/portal/[categoryId]`) to dynamically generate records tables, Recharts distributions + accessible tables, Record Detail modals, and full-field Add/Edit forms from all 36 `catalog.json` definitions.
- Built server routes `/api/portal/formulas`, `/api/portal/invite`, and `/api/portal/workbook`; non-blocking Supabase session detection in `server.ts` and `middleware.ts`.
- Eliminated client role-switching spoof dropdown, prefilled credentials, 1-click demo login buttons, hardcoded faculty/student records, and fabricated scores from `PlatformContext`, `RoleLoginCard`, `/super-admin`, `/dean`, `/department-admin`, `/coordinator`, `/analytics`, `/audit-logs`, `/evidence`, and `/`.
- Restored honest `BLOCKED` / `IN_PROGRESS` phase statuses in `PHASE_STATUS.md` and documented backend environment blockers in `KNOWN_ISSUES.md`.

## 2026-11-24 — Dashboard-first source audit

Adopted the owner-provided master prompt and confirmed existing repository. Established source inventory (`source_audit.py`), address-level formula registry (`2,282` cells), canonical SQL draft migrations (`000004`–`000005`), and source round-trip proof.
