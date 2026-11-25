# Formula inventory

All 2,282 actual source formula cells are listed in artifacts/phase-0/formula-registry.json with module, sheet, address, original OOXML expression/attributes, normalized expression, structural A1 dependencies, formula edges and evaluation status. Counts: TLR 535; RP 25; GO 1,676; OI 36; PR 10.

Shared formula followers retain their original empty expression plus shared anchor and expanded expression. All 2,282 normalized expressions match an independent ExcelJS read in automated tests. Structural references are extracted for all formulas; direct/indirect cycle detection and dependency unavailability propagation are tested. This is not semantic validation of periods, units, official rules or calculations.

Three original self-references remain PENDING_CORRECTION; 2,279 other formulas are NOT_EVALUATED. Implementation versions and independent numerical reference fixtures remain null. Original formula expressions are never rewritten.

Controlled edits clear stale caches and request recalculation. No recalculated value or official mark is claimed. Known semantic/range issues remain documented in FORMULA_ISSUES.md.
