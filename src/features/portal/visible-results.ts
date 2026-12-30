import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";

/**
 * What a Faculty member or Coordinator may see of a module calculated from the whole department's
 * data: results and totals of the sheets they can open, nothing about the others.
 */
export function reportForVisibleSheets(
  report: ModuleEvaluationReport,
  visibleSheetIds: Set<string>
): ModuleEvaluationReport {
  const formulaResults = report.formulaResults.filter((r) => visibleSheetIds.has(r.categoryId));
  const count = (status: string) => formulaResults.filter((r) => r.status === status).length;
  return {
    ...report,
    formulaResults,
    sheetRollups: report.sheetRollups.filter((r) => visibleSheetIds.has(r.categoryId)),
    calculatedCount: count("CALCULATED"),
    pendingCount: count("PENDING_INPUTS"),
    quarantinedCount: count("QUARANTINED_DEFECT"),
  };
}
