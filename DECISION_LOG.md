# Decisions and constraints

- 2026-11-24: Owner instructed correction of the existing repository using NIRF_CODEX_MASTER_BUILD_PROMPT (1).md, without further target-selection questions. MASTER_BUILD_PROMPT.md is an exact working copy.
- Latest prompt overrides old approval/spreadsheet/four-role requirements. Original documents and templates are not rewritten.
- References/Excels is the audit's canonical path. The five files directly under References are byte-identical duplicates, not ten unique workbooks.
- No missing ownership, official normalization or source formula correction is inferred. OI student categories require trusted identity mapping; PR contact categories remain institutional.
- Source metadata and formula registry may be recorded in review artifacts; original cell values and embedded document media stay under ignored artifacts/private.
- git switch -c codex/dashboard-first-rebuild failed because the workspace cannot write .git/refs. No escalation, remote push or history rewrite was attempted. Baseline Git archive and prompt copy are at /tmp/nirf-checkpoint-20261124; this is a recovery copy, not a Git branch/commit.
- Local Python ZIP/XML code is an audit proof only. It does not replace Supabase Edge Functions or demonstrate Deno runtime feasibility.
- External relationships exist in original RP and PR packages. Trusted-source audit preserves and never follows them. Untrusted packages with external relationships are rejected by the proof. Production compatibility/quarantine rules remain to implement.
- Restricted exports remain blocked in the proof. No full institutional template is returned under department scope.
- 2026-12-06: Owner instructed that every Super Admin feature must also be in the Developer portal. Developer is mapped to Super Admin on the server with the same limits (no Super Admin or Developer account creation); audit rows keep the real role. Super Admin, Dean, HOD and Coordinator behaviour is unchanged.
- 2026-12-06: Owner asked for Super Admin creation from the Developer dashboard and an all-users tab with login credentials. Developer can now create Super Admin accounts; the tab shows login emails and lets the Developer set new passwords. Existing passwords cannot be displayed (Supabase stores one-way hashes). Developer accounts cannot be created or deleted from the portal.
- 2026-12-07: Owner asked that Dean (and HOD, who already could) edit records uploaded by anyone, reflected on every dashboard. Dean now has record write access like Super Admin but no account or module management. Deleted (archived) records stay out of every dashboard and export.
- 2026-12-07: Owner asked for a college-wide consolidated export on the Dean and Super Admin dashboards: choose any of the uploaded templates; each Excel keeps the original sheets with every department's rows one after another (Sl. No. across the college). Department copies of a template are grouped by their identical sheet names.
