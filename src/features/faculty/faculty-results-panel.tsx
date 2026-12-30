"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePlatform } from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import { fetchPortalJson } from "@/lib/query-client";
import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";

/** Results the portal calculates from the department's sheets. Faculty read and download them; they never fill them. */
export function FacultyResultsPanel() {
  const { member, modules, categories, activeCycleId, overview } = usePlatform();
  const [busyModule, setBusyModule] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const ownSheetIds = useMemo(() => new Set(categories.map((c) => c.id)), [categories]);
  // Changes whenever records are added, edited or imported, so the results are read again.
  const dataSignature = useMemo(
    () => overview.map((o) => `${o.category_id}:${o.records}:${o.last_updated}`).join("|"),
    [overview]
  );

  const query = useQuery({
    queryKey: ["portal", "evaluate_all", { faculty: member?.user_id, cycle: activeCycleId || "", dataSignature }],
    enabled: modules.length > 0,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams({ action: "evaluate_all" });
      if (activeCycleId) qs.set("cycle", activeCycleId);
      return fetchPortalJson<{ reports?: ModuleEvaluationReport[] }>(`/api/portal?${qs.toString()}`, signal);
    },
  });

  const groups = (query.data?.reports || [])
    .map((report) => {
      const bySheet = new Map<string, ModuleEvaluationReport["formulaResults"]>();
      for (const result of report.formulaResults) {
        if (ownSheetIds.has(result.categoryId)) continue; // shown inside the person's own sheet
        bySheet.set(result.sheet, [...(bySheet.get(result.sheet) || []), result]);
      }
      return { code: report.moduleCode, sheets: [...bySheet] };
    })
    .filter((g) => g.sheets.length > 0);

  const download = async (code: string) => {
    setBusyModule(code);
    setDownloadError(null);
    try {
      const qs = new URLSearchParams({ action: "results_workbook", module: code });
      if (activeCycleId) qs.set("cycle", activeCycleId);
      const res = await fetch(`/api/portal?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "The results could not be downloaded.");
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1];
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name || `${code}_Results.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "The results could not be downloaded.");
    } finally {
      setBusyModule(null);
    }
  };

  if (modules.length === 0 || (!query.isLoading && !query.isError && groups.length === 0)) return null;

  return (
    <section className="nirf-card p-6 space-y-5" aria-labelledby="faculty-results-title">
      <div>
        <h2 id="faculty-results-title" className="font-display text-lg font-semibold text-text-primary">
          Calculated Results
        </h2>
        <p className="text-xs text-text-muted">
          The portal calculates these from all the sheets of your department, including data still waiting for approval. You do not fill them.
        </p>
      </div>

      {(downloadError || query.isError) && (
        <p role="alert" className="p-3 rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg text-xs text-semantic-error">
          {downloadError || "The results could not be loaded. Refresh the page to try again."}
        </p>
      )}
      {query.isLoading && <p className="text-xs text-text-muted">Calculating results...</p>}

      {groups.map((group) => (
        <div key={group.code} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-text-primary">
              {group.code} — {modules.find((m) => m.code === group.code)?.name || "Excel module"}
            </h3>
            <button
              type="button"
              onClick={() => void download(group.code)}
              disabled={busyModule !== null}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              <PortalIcon name="doc" />
              <span>{busyModule === group.code ? "Preparing..." : "Download Results (.xlsx)"}</span>
            </button>
          </div>
          {group.sheets.map(([sheet, results]) => (
            <div key={sheet} className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>{sheet}</th>
                    <th className="text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.cell}>
                      <td className="text-text-primary">{r.label}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">
                        {r.status === "CALCULATED" ? (
                          <strong className="text-text-primary">{r.formattedValue}</strong>
                        ) : (
                          <span className="text-text-muted">
                            {r.status === "QUARANTINED_DEFECT" ? "Formula error in template" : "Waiting for data"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
