"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { fetchPortalJson } from "@/lib/query-client";
import {
  Table as TableIcon,
  Info,
  BarChart3,
  Layers,
  Lock,
  AlertTriangle,
} from "lucide-react";
import {
  MAX_EXCEL_MODULES,
  formatModuleDisplayName,
} from "@/features/portal/model";
import {
  usePlatform,
} from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import { NirfSkeleton, useChartTokens } from "@/components/ui/nirf-ui";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";
import { formatDateTime } from "@/lib/format-date";

const LazyBarChart = dynamic(
  () => import("@/components/ui/nirf-bar-chart").then((m) => m.NirfBarChart),
  { ssr: false, loading: () => <NirfSkeleton className="h-72 w-full rounded-xl" /> }
);

const LiveFormulaPanel = dynamic(
  () => import("@/components/ui/live-formula-panel").then((m) => m.LiveFormulaPanel),
  { ssr: false, loading: () => <NirfSkeleton className="h-32 w-full rounded-xl" /> }
);

export default function AnalyticsPage() {
  const {
    sessionStatus,
    member,
    departments,
    activeCycleId,
    activeDepartmentId,
    overview,
    modules,
    categoryById,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
    getScoreStatus,
  } = usePlatform();

  const [showTable, setShowTable] = useState(false);
  const chart = useChartTokens();
  const scoreStatus = getScoreStatus();

  const isLoadingSession = sessionStatus === "loading";
  const isAuthorized =
    sessionStatus === "authenticated" &&
    Boolean(member);

  const moduleEvalSignature = modules
    .map((m) => `${m.code}:${m.updatedAt || m.sha256 || ""}`)
    .join("|");

  const effectiveEvalDept =
    member?.role === "department_admin" ||
    member?.role === "coordinator" ||
    member?.role === "faculty"
      ? member.department_id || ""
      : activeDepartmentId || "";

  const evalQuery = useQuery({
    queryKey: [
      "portal",
      "evaluate_all",
      {
        cycle: activeCycleId || "",
        department: effectiveEvalDept,
        sig: moduleEvalSignature,
        totalCommittedRecords,
      },
    ],
    enabled: isAuthorized && modules.length > 0,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams({ action: "evaluate_all" });
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (effectiveEvalDept) qs.set("department", effectiveEvalDept);
      return fetchPortalJson<{ reports?: ModuleEvaluationReport[] }>(
        `/api/portal?${qs.toString()}`,
        signal
      );
    },
  });
  const evalReports = evalQuery.data?.reports || [];
  const evalLoading = evalQuery.isFetching && evalReports.length === 0;

  const showDeptTags =
    (member?.role === "super_admin" || member?.role === "developer" || member?.role === "dean") && !activeDepartmentId;

  const moduleBreakdown = useMemo(
    () =>
      modules.map((m) => ({
        module: m.code,
        name: formatModuleDisplayName(m, departments, showDeptTags),
        weight: `${m.weight}%`,
        records: overview
          .filter((o) => categoryById(o.category_id)?.module === m.code)
          .reduce((s, r) => s + Number(r.records || 0), 0),
      })),
    [modules, departments, showDeptTags, overview, categoryById]
  );

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      {/* Analytics Header */}
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Analytics &amp; Reporting Center</span>
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            Institutional Coverage &amp; Parameter Analytics
          </h1>
          <p className="text-sm text-text-muted max-w-2xl">
            Live authorized database counts and calculation statuses across all {modules.length} / {MAX_EXCEL_MODULES} uploaded Excel modules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start shrink-0">
          <DashboardManualButton manualKey="analytics" />
          <button
            type="button"
            onClick={() => setShowTable(!showTable)}
            className="nirf-btn nirf-btn-secondary text-xs shrink-0"
          >
            <TableIcon className="h-4 w-4 text-accent-text" aria-hidden="true" />
            <span>{showTable ? "Chart View" : "Accessible Table"}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="nirf-card border-border-strong bg-panel-2 p-5 flex flex-col justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-accent-text">
            Authorized Records in Scope
          </p>
          {isLoadingSession ? (
            <NirfSkeleton className="h-9 w-24 my-2" />
          ) : (
            <p className="font-display text-3xl font-semibold text-text-primary my-2 tabular-nums">
              {isAuthorized ? totalCommittedRecords.toLocaleString() : "—"}
            </p>
          )}
          <p className="text-xs text-text-muted">
            {isAuthorized ? "Matching active filters" : "Sign in required"}
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Populated Input Categories
          </p>
          {isLoadingSession ? (
            <NirfSkeleton className="h-9 w-24 my-2" />
          ) : (
            <p className="font-display text-3xl font-semibold text-text-primary my-2 tabular-nums">
              {isAuthorized
                ? `${coveredCategoriesCount} / ${totalInputCategoriesCount}`
                : "—"}
            </p>
          )}
          <p className="text-xs text-text-muted">
            Input worksheets with data
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Evaluated Formulas &amp; Score
          </p>
          {(() => {
            const calcCount = evalReports.reduce((s, r) => s + r.calculatedCount, 0);
            const totalCount = evalReports.reduce(
              (s, r) => s + r.formulaResults.length,
              0
            );
            return (
              <>
                <p className="font-display text-2xl font-semibold text-text-primary my-2 flex items-center gap-2 tabular-nums">
                  {scoreStatus.isCalculable ? (
                    <span>{scoreStatus.overallScore}</span>
                  ) : calcCount > 0 ? (
                    <span>{calcCount} Calculated</span>
                  ) : (
                    <>
                      <AlertTriangle className="h-5 w-5 shrink-0 text-semantic-warning" aria-hidden="true" />
                      <span className="text-semantic-warning">Unavailable</span>
                    </>
                  )}
                </p>
                <p className="text-xs text-text-muted">
                  {calcCount > 0
                    ? `${calcCount}/${totalCount} active Excel formulas computed`
                    : "Awaiting verified formula inputs"}
                </p>
              </>
            );
          })()}
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Perception Survey Marks
          </p>
          <p className="font-display text-2xl font-semibold text-semantic-warning my-2 flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Unavailable</span>
          </p>
          <p className="text-xs text-text-muted">
            External NIRF benchmark; never inferred
          </p>
        </div>
      </div>

      {/* Module Breakdown Chart or Table */}
      <div className="nirf-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Record Distribution by NIRF Module
            </h2>
            <p className="text-xs text-text-muted">
              Reflects live committed records in your authorized scope
            </p>
          </div>
          <Layers className="h-4 w-4 text-accent-text shrink-0" aria-hidden="true" />
        </div>

        {isLoadingSession ? (
          <NirfSkeleton className="h-72 w-full rounded-xl" />
        ) : !isAuthorized ? (
          <div className="p-10 rounded-xl border border-border bg-bg-2 text-center space-y-3">
            <Lock className="h-7 w-7 text-accent-text mx-auto" aria-hidden="true" />
            <p className="text-xs text-text-muted max-w-md mx-auto">
              Sign in with an institutional role (Super Admin, Dean, HOD, or Coordinator) to view real module analytics. Developer accounts have no default institutional data access.
            </p>
            <Link
              href="/auth/login"
              className="nirf-btn nirf-btn-primary text-xs inline-flex"
            >
              <span>Portal Sign In</span>
              <PortalIcon name="arrow" />
            </Link>
          </div>
        ) : totalCommittedRecords === 0 ? (
          <div className="p-10 rounded-xl border border-border bg-bg-2 text-center text-xs text-text-muted">
            No imported or manual records available for current filters. Import XLSX workbooks or add records to generate live charts.
          </div>
        ) : showTable ? (
          <div className="table-scroll rounded-xl border border-border">
            <table className="nirf-table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Name</th>
                  <th>Weightage</th>
                  <th>Committed Records</th>
                </tr>
              </thead>
              <tbody>
                {moduleBreakdown.map((m) => (
                  <tr key={m.module}>
                    <td className="font-mono font-bold text-accent-text">
                      {m.module}
                    </td>
                    <td className="font-semibold">{m.name}</td>
                    <td className="tabular-nums">{m.weight}</td>
                    <td className="font-bold tabular-nums">{m.records}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-2">
            {moduleBreakdown.length > 20 && (
              <p className="text-xs text-text-muted">
                Showing top 20 modules by records in bar chart (switch to Accessible Table for all {moduleBreakdown.length} modules).
              </p>
            )}
            <div className="h-72 w-full">
              <LazyBarChart
                data={
                  moduleBreakdown.length > 20
                    ? [...moduleBreakdown].sort((a, b) => b.records - a.records).slice(0, 20)
                    : moduleBreakdown
                }
                xKey="module"
                labelKey="name"
                yKey="records"
                seriesName="Committed Records"
                tokens={chart}
              />
            </div>
          </div>
        )}
      </div>

      {/* Category Details Table */}
      {isAuthorized && overview.some((row) => !row.source_only) && (
        <div className="nirf-card p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-text-primary">
            Populated Source Categories Drill-Down
          </h2>
          <div className="table-scroll rounded-xl border border-border">
            <table className="nirf-table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Category</th>
                  <th>Department</th>
                  <th>Records</th>
                  <th>Last Updated</th>
                </tr>
              </thead>
              <tbody>
                {overview.filter((row) => !row.source_only).map((row, idx) => {
                  const cat = categoryById(row.category_id);
                  return (
                    <tr key={idx}>
                      <td className="font-mono font-bold text-accent-text">
                        {cat?.module}
                      </td>
                      <td className="font-semibold">
                        <Link
                          href={`/workbooks/${cat?.module}?category=${encodeURIComponent(
                            row.category_id
                          )}`}
                          className="text-accent-text hover:underline"
                        >
                          {cat?.name || row.category_id}
                        </Link>
                      </td>
                      <td className="font-mono">
                        {departments.find((d) => d.id === row.department_id)
                          ?.code || "Institutional"}
                      </td>
                      <td className="font-bold tabular-nums">
                        {row.records}
                      </td>
                      <td className="text-text-muted tabular-nums">
                        {formatDateTime(row.last_updated)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Live Excel Formulas & Rollups */}
      {isAuthorized && (
        <LiveFormulaPanel reports={evalReports} loading={evalLoading} />
      )}

      {/* Calculation Provenance Banner */}
      <div className="nirf-card p-4 bg-semantic-info-bg border-semantic-info-border text-xs text-text-primary flex items-start gap-3">
        <Info className="h-4 w-4 text-semantic-info shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          <strong>Calculation Policy:</strong> Missing inputs are never replaced with zero, medians are never averaged across departments, and national normalization parameters remain unavailable until officially evaluated.
        </p>
      </div>
    </div>
  );
}
