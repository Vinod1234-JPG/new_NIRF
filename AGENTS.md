# NIRF development instructions

Read MASTER_BUILD_PROMPT.md first. It is the canonical copy of the owner-supplied dashboard-first prompt; subsequent owner decisions take precedence. Read PHASE_STATUS.md and docs/phases/00.md before resuming.

The intended target is this existing repository, confirmed by the owner on 24 November 2026. Preserve working code and confidential sources. Five roles include Dean; Dean and Super Admin share institutional reads; Dean also edits records (owner decision 2026-12-07; see SECURITY.md). Developer has Super Admin powers (owner decision 2026-12-06; see SECURITY.md). Use dashboards and structured forms, never a spreadsheet editor. No human approval workflow. Source fields containing verification terminology retain their factual meaning.

Keep original workbook templates immutable; use backend authorization, actual database data, safe exact-template exports and honest unavailable calculation states. Never publish confidential sources, invent scores, claim deployment, or mark phases verified without actual evidence.

Execute phases 0–14 in order. Current gate is blocked; do not bypass it. Local Python is source-audit tooling only, not a replacement backend. See DECISION_LOG.md for checkpoint restrictions and KNOWN_ISSUES.md for blockers. Do not push or rewrite Git history without authorization.
