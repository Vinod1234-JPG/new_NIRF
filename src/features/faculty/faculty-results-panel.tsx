"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { usePlatform } from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import { fetchPortalJson } from "@/lib/query-client";
import { CalculatedResultsTable } from "@/components/category/calculated-results-card";
import { UpdateStatusBadge } from "@/components/ui/update-status-badge";
import { downloadModuleResults } from "@/features/faculty/download-results";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { buildRecordCountByCategoryMap, getCategoryUpdateStatus } from "@/features/portal/update-status";
import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";

/** Results the portal calculates from the department's sheets. Faculty read and download them; they never fill them. */
export function FacultyResultsPanel() {
  const { member, modules, categories, activeCycleId, overview } = usePlatform();
  const [busyModule, setBusyModule] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const calculated = useMemo(() => categories.filter(isCalculationSheet), [categories]);
  const counts = useMemo(
    () => buildRecordCountByCategoryMap(overview, member?.department_id),
    [overview, member?.department_id]
  );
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
    .map((report) => ({
      code: report.moduleCode,
      sheets: calculated
        .filter((c) => c.module === report.moduleCode)
        .map((sheet) => ({
          sheet,
          status: getCategoryUpdateStatus(sheet, counts),
          results: report.formulaResults.filter((r) => r.categoryId === sheet.id),
        })),
    }))
    .filter((g) => g.sheets.length > 0);

  const download = async (code: string) => {
    setBusyModule(code);
    setDownloadError(null);
    try {
      await downloadModuleResults(code, activeCycleId);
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
          {group.sheets.map(({ sheet, status, results }) => (
            <div key={sheet.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <UpdateStatusBadge status={status} />
                {Boolean(status.missingSheets?.length) && (
                  <span className="text-text-muted">Still empty: {status.missingSheets!.join(", ")}</span>
                )}
                <Link
                  href={`/workbooks/${encodeURIComponent(group.code)}?category=${encodeURIComponent(sheet.id)}`}
                  className="ml-auto font-bold text-accent-text hover:underline"
                >
                  View sheet →
                </Link>
              </div>
              <CalculatedResultsTable title={sheet.name} results={results} />
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
