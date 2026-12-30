import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";
import { isCalculationSheet } from "./calculation-sheets";
import type { Category } from "./model";

/**
 * What a Faculty member may see of a module calculated from the whole department's data: the
 * calculation sheets' results, and details of their own sheets only.
 */
export function reportForFaculty(
  report: ModuleEvaluationReport,
  categories: Category[],
  ownSheetIds: Set<string>
): ModuleEvaluationReport {
  const calculated = new Set(categories.filter(isCalculationSheet).map((c) => c.id));
  const formulaResults = report.formulaResults.filter(
    (r) => calculated.has(r.categoryId) || ownSheetIds.has(r.categoryId)
  );
  const count = (status: string) => formulaResults.filter((r) => r.status === status).length;
  return {
    ...report,
    formulaResults,
    sheetRollups: report.sheetRollups.filter((r) => ownSheetIds.has(r.categoryId)),
    calculatedCount: count("CALCULATED"),
    pendingCount: count("PENDING_INPUTS"),
    quarantinedCount: count("QUARANTINED_DEFECT"),
  };
}
