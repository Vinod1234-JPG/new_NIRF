"use client";

import React from "react";
import type { EvaluatedFormulaResult } from "@/formula-engine/excel-evaluator";

/** The values of a dashboard or summary sheet, worked out by the portal. Nobody types them. */
export function CalculatedResultsCard({
  sheetName,
  results,
  missingSheets,
  loading,
  failed,
  showFormulas,
  action,
}: {
  sheetName: string;
  results: EvaluatedFormulaResult[];
  /** Data sheets that are still empty. */
  missingSheets: string[];
  loading: boolean;
  failed: boolean;
  showFormulas: boolean;
  action?: React.ReactNode;
}) {
  return (
    <section className="nirf-card p-6 space-y-4" aria-labelledby="calculated-results-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="calculated-results-title" className="font-display text-lg font-semibold text-text-primary">
            Calculated Results · {sheetName}
          </h3>
          <p className="text-xs text-text-muted">
            {missingSheets.length > 0
              ? `Not complete yet. Still empty: ${missingSheets.join(", ")}.`
              : "Calculated by the portal from the data entered in the other sheets."}
          </p>
        </div>
        {action}
      </div>
      {loading ? (
        <p className="py-6 text-center text-xs text-text-muted">Calculating results...</p>
      ) : failed ? (
        <p role="alert" className="p-3 rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg text-xs text-semantic-error">
          The results could not be loaded. Refresh the page to try again.
        </p>
      ) : (
        <>
          <CalculatedResultsTable title="Result" results={results} showFormulas={showFormulas} />
          {missingSheets.length === 0 && results.some((r) => r.status === "PENDING_INPUTS") && (
            <p className="text-xs text-text-muted">
              &ldquo;Waiting for data&rdquo; means a needed column is still blank in those sheets, or an official score is not entered yet.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function CalculatedResultsTable({
  title,
  results,
  showFormulas = false,
}: {
  title: string;
  results: EvaluatedFormulaResult[];
  showFormulas?: boolean;
}) {
  return (
    <div className="table-scroll rounded-[var(--r-md)] border border-border">
      <table className="nirf-table">
        <thead>
          <tr>
            <th>{title}</th>
            {showFormulas && <th>Cell</th>}
            {showFormulas && <th>Formula</th>}
            <th className="text-right">Value</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => (
            <tr key={r.cell}>
              <td className="font-semibold text-text-primary">
                {r.label}
                {r.note && (
                  <span className="block max-w-[640px] whitespace-normal text-[11px] font-normal text-text-muted">
                    {r.status === "PENDING_INPUTS" ? r.note : `Template formula corrected. ${r.note}`}
                  </span>
                )}
              </td>
              {showFormulas && <td className="font-mono text-text-muted">{r.cell}</td>}
              {showFormulas && (
                <td className="font-mono text-[11px] text-text-muted max-w-[280px] truncate" title={`=${r.expression}`}>
                  ={r.expression}
                </td>
              )}
              <td className="text-right whitespace-nowrap tabular-nums">
                {r.status === "CALCULATED" ? (
                  <strong className="text-text-primary">{r.formattedValue}</strong>
                ) : (
                  <span className="text-text-muted" title={r.status === "QUARANTINED_DEFECT" ? r.error : undefined}>
                    {r.status === "QUARANTINED_DEFECT" ? "Formula error in template" : "Waiting for data"}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
