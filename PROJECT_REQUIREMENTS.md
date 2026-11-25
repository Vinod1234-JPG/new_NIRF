# Current project requirements

MASTER_BUILD_PROMPT.md is authoritative. Earlier four-role, spreadsheet and approval requirements are superseded. This document describes requirements, not implemented functionality.

| Area | Current requirement | Master section |
|---|---|---|
| Identity | Developer, Super Admin, Dean, Department Admin/HOD, Coordinator; five dedicated login routes; server identity and MFA | 4 |
| Institutional reading | Same queries, filters, data and report scope for Dean and Super Admin; Dean cannot mutate | 4, 8 |
| Department access | Membership and category assignment enforced by DB, backend and private storage | 4–5 |
| Collection | Import existing data, structured add/edit forms, automatic validation and direct transactional save | 6–7 |
| Source coverage | Five modules, 36 exact categories; original field labels and full details; Read Me guidance and read-only analytical areas | 3 |
| Analytics | Authorized actual records; correct sums, denominators and medians; explicit missing/invalid/pending states | 8–9 |
| Excel | Immutable templates, all formulas, exact original structure, controlled OOXML changes, no scoped leakage or truncation | 9 |
| History | Atomic server audit, revisions, private evidence and permitted restore; no approval state machine | 10 |
| Design | Forest green/white, accessible responsive charts/tables/forms, functional drill-downs | 11 |
| Delivery | Sequential evidence-backed gates; Next.js/Vercel and Supabase; no unsupported completion claims | 12–15 |

Preserve source fields such as Approved Intake, Verified By and Update Verification Log. They are data attributes, not permission or workflow gates. Unknown ownership fails closed; never assign unmapped institutional records to the uploader.
