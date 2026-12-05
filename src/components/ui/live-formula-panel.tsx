"use client";

import React from "react";
import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";
import { PortalIcon } from "@/components/landing/portal-theme";

interface LiveFormulaPanelProps {
  reports: ModuleEvaluationReport[];
  title?: string;
  subtitle?: string;
  loading?: boolean;
  compact?: boolean;
}

/**
 * Displays live server-evaluated Excel formulas and numeric column rollups
 * across Super Admin, Dean, HOD, Analytics, and Coordinator workspaces.
 */
export function LiveFormulaPanel({
  reports,
  title = "Live Calculated Workbook Metrics & Formulas",
  subtitle = "Automatically computed from active database records and uploaded Excel formulas",
  loading = false,
  compact = false,
}: LiveFormulaPanelProps) {
  const allFormulas = reports.flatMap((r) =>
    r.formulaResults.map((fr) => ({ ...fr, moduleCode: r.moduleCode }))
  );
  const allRollups = reports.flatMap((r) =>
    r.sheetRollups
      .filter((sr) => sr.columnTotals.length > 0)
      .map((sr) => ({ ...sr, moduleCode: r.moduleCode }))
  );

  const calculatedCount = allFormulas.filter((f) => f.status === "CALCULATED").length;
  const quarantinedCount = allFormulas.filter(
    (f) => f.status === "QUARANTINED_DEFECT"
  ).length;

  if (!loading && allFormulas.length === 0 && allRollups.length === 0) {
    return null;
  }

  return (
    <div className="nirf-card p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary flex items-center gap-2">
            <PortalIcon name="chart" />
            <span>{title}</span>
          </h2>
          <p className="text-xs text-text-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold shrink-0">
          {calculatedCount > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-semantic-success-bg border border-semantic-success-border text-semantic-success tabular-nums">
              {calculatedCount} Formula{calculatedCount === 1 ? "" : "s"} Calculated
            </span>
          )}
          {quarantinedCount > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-semantic-error-bg border border-semantic-error-border text-semantic-error tabular-nums">
              {quarantinedCount} Circular Quarantined
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-text-muted py-3">
          Evaluating active workbook formulas and numeric totals...
        </p>
      ) : (
        <div className="space-y-4">
          {allRollups.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-1">
              {allRollups.slice(0, compact ? 6 : 60).map((sr) => (
                <div
                  key={`${sr.moduleCode}-${sr.categoryId}`}
                  className="p-3.5 rounded-[var(--r-sm)] border border-border bg-panel-2 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-text-primary truncate">
                      {sr.moduleCode} · {sr.sheet}
                    </span>
                    <span className="font-mono text-[11px] text-accent-text shrink-0 tabular-nums">
                      {sr.recordCount} rows
                    </span>
                  </div>
                  <div className="space-y-1">
                    {sr.columnTotals.slice(0, 3).map((col) => (
                      <div
                        key={col.key}
                        className="flex items-center justify-between gap-2 text-text-muted"
                      >
                        <span className="truncate">{col.label}</span>
                        <span className="font-mono font-bold text-text-primary shrink-0 tabular-nums">
                          {col.total.toLocaleString()} (avg {col.average.toLocaleString()})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {allFormulas.length > 0 && (
            <div className="table-scroll max-h-72 overflow-y-auto rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Sheet / Cell</th>
                    <th>Metric / Label</th>
                    <th>Formula</th>
                    <th className="text-right">Calculated Value</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {allFormulas.slice(0, compact ? 25 : 250).map((fr, idx) => (
                    <tr key={`${fr.moduleCode}-${fr.categoryId}-${fr.cell}-${idx}`}>
                      <td className="font-mono font-bold text-accent-text whitespace-nowrap">
                        {fr.moduleCode}
                      </td>
                      <td className="text-text-muted whitespace-nowrap">
                        {fr.sheet} ({fr.cell})
                      </td>
                      <td className="font-semibold text-text-primary max-w-[200px] truncate">
                        {fr.label}
                      </td>
                      <td className="font-mono text-[11px] text-text-muted max-w-[200px] truncate">
                        ={fr.expression}
                      </td>
                      <td className="font-mono font-bold text-right text-text-primary whitespace-nowrap tabular-nums">
                        {fr.formattedValue}
                      </td>
                      <td>
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            fr.status === "CALCULATED"
                              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                              : fr.status === "QUARANTINED_DEFECT"
                              ? "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                              : "bg-panel-2 border-border text-text-muted"
                          }`}
                        >
                          {fr.status === "CALCULATED"
                            ? "Calculated"
                            : fr.status === "QUARANTINED_DEFECT"
                            ? "Quarantined"
                            : "Pending"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
