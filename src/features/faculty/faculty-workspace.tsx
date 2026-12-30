"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { usePlatform } from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import { QueriesTrackerPanel } from "@/components/queries/queries-tracker-panel";
import { ApprovalQueuePanel } from "@/components/pipeline/approval-queue-panel";
import { FacultyManagementPanel } from "@/components/staff/faculty-management-panel";
import { usePortalQueries } from "@/features/queries/use-portal-queries";
import { buildQueryRedirectHref } from "@/features/queries/types";
import {
  buildRecordCountByCategoryMap,
  getCategoryUpdateStatus,
  getCoordinatorUpdateStatus,
  isWritableWorksheetCategory,
} from "@/features/portal/update-status";
import {
  UpdateStatusBadge,
  UpdateStatusLegend,
  updateSurfaceClass,
} from "@/components/ui/update-status-badge";
import { FacultyResultsPanel } from "@/features/faculty/faculty-results-panel";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { formatDateTime } from "@/lib/format-date";

export function FacultyWorkspace() {
  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    cycles,
    activeCycleId,
    overview,
    assignments,
    auditLogs,
    modules,
    categories,
    categoryById,
    totalCommittedRecords,
    dataError,
    refreshWorkspace,
  } = usePlatform();

  const isAuthorizedFaculty =
    sessionStatus === "authenticated" &&
    (member?.role === "faculty" ||
      member?.role === "coordinator" ||
      member?.role === "department_admin");

  const dept = departments.find((d) => d.id === member?.department_id);
  const activeCycleName = cycles.find((c) => c.id === activeCycleId)?.name;

  const myAssignedIds = useMemo(
    () =>
      member?.user_id
        ? assignments
            .filter((a) => a.user_id === member.user_id)
            .map((a) => a.category_id)
        : [],
    [assignments, member?.user_id]
  );

  const visibleCategories = useMemo(() => {
    if (!isAuthorizedFaculty) return [];
    if (member?.role === "faculty") {
      // The calculation sheets are listed under Calculated Results.
      return categories.filter((c) => myAssignedIds.includes(c.id) && !isCalculationSheet(c));
    }
    if (member?.role === "coordinator") {
      return categories.filter((c) => myAssignedIds.includes(c.id));
    }
    return categories.filter(
      (c) => c.scope === "verified-department-and-category-assignment"
    );
  }, [categories, isAuthorizedFaculty, member?.role, myAssignedIds]);

  const countsByCategory = useMemo(
    () => buildRecordCountByCategoryMap(overview, member?.department_id),
    [overview, member?.department_id]
  );

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const overallStatus = useMemo(
    () =>
      getCoordinatorUpdateStatus(
        visibleCategories.filter(isWritableWorksheetCategory).map((c) => c.id),
        categoryMap,
        countsByCategory
      ),
    [visibleCategories, categoryMap, countsByCategory]
  );

  const { queries: facultyQueries } = usePortalQueries({ enabled: isAuthorizedFaculty });
  const openQueryCategoryMap = useMemo(() => {
    const map = new Map<string, (typeof facultyQueries)[number]>();
    for (const q of facultyQueries) {
      if (q.status !== "open") continue;
      if (!map.has(q.category_id)) map.set(q.category_id, q);
    }
    return map;
  }, [facultyQueries]);

  const myDeptScope =
    dept?.code || (member?.department_id ? "Assigned Department" : "Unassigned Dept");

  return (
    <div className="space-y-8 pb-12 nirf-view-fade">
      {/* Header Card */}
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-badge-bg text-badge-fg text-xs font-bold">
            <PortalIcon name="doc" />
            <span>Faculty Portal · Department Scope: {myDeptScope}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            {member?.full_name
              ? `${member.full_name} — Faculty Workspace`
              : "Faculty Data Entry Workspace"}
          </h1>
          <p className="text-sm text-text-muted">
            View, enter records, and upload Excel templates (.xlsx) strictly inside the department worksheets unlocked for you by your Coordinator or HOD.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <DashboardManualButton manualKey="faculty" />
          {sessionStatus === "authenticated" && (
            <button
              type="button"
              onClick={() => void refreshWorkspace()}
              className="nirf-btn nirf-btn-secondary text-xs"
            >
              <PortalIcon name="grid" />
              <span>Sync Unlocked Sheets</span>
            </button>
          )}
          <Link href="/analytics" className="nirf-btn nirf-btn-primary text-xs">
            <PortalIcon name="chart" />
            <span>View Analytics</span>
          </Link>
        </div>
      </div>

      {dataError && (
        <div className="p-4 rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg text-xs text-semantic-error">
          {dataError}
        </div>
      )}

      {!backendConfigured && (
        <div className="p-4 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg text-xs text-semantic-warning">
          <strong>Live Supabase connection unavailable:</strong> Connect your Supabase environment and apply portal migrations before signing in as Faculty.
        </div>
      )}

      {sessionStatus !== "authenticated" && (
        <div className="p-4 rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-semantic-error">
          <span>
            <strong>Authentication required:</strong> Sign in with your Faculty account credentials to view and upload data to unlocked Excel sheets.
          </span>
          <Link href="/faculty/login" className="nirf-btn nirf-btn-primary text-xs shrink-0">
            <PortalIcon name="lock" />
            <span>Faculty Sign In</span>
          </Link>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Unlocked Excel Sheets
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="grid" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-text-primary tabular-nums">
            {isAuthorizedFaculty ? visibleCategories.length : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Unlocked by Coordinator / HOD
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Records in Unlocked Scope
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="db" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-text-primary tabular-nums">
            {isAuthorizedFaculty ? totalCommittedRecords.toLocaleString() : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Saved records across unlocked sheets
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Recent Operations
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="cal" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-text-primary tabular-nums">
            {isAuthorizedFaculty ? auditLogs.length : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Logged additions, edits &amp; imports
          </p>
        </div>
      </div>

      {/* Upload Approval Pipeline Status & Returned Rows */}
      {/* HOD opening Faculty Space sees every Faculty member in the department. */}
      {isAuthorizedFaculty && member?.role === "department_admin" && (
        <FacultyManagementPanel actorRole="department_admin" />
      )}

      {isAuthorizedFaculty && <ApprovalQueuePanel reviewerRole="faculty" />}

      {/* Reviewer Queries Inbox */}
      {isAuthorizedFaculty && (
        <QueriesTrackerPanel
          mode="coordinator"
          title="Queries & Mistakes Flagged on Your Sheets"
          subtitle="Sent by Dean, Super Admin, or HOD. Open Fix Mistake in Sheet to jump directly to the highlighted row."
        />
      )}

      {/* Unlocked Excel Sheets Grid */}
      <div className="nirf-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Your Unlocked Excel Worksheets ({visibleCategories.length})
              </h2>
              {isAuthorizedFaculty && visibleCategories.length > 0 && (
                <UpdateStatusBadge
                  status={overallStatus}
                  showCounts
                  noun="sheets"
                />
              )}
            </div>
            <p className="text-xs text-text-muted">
              Open a sheet below to fill it: add rows, or download its template and upload the filled Excel file (.xlsx).{member?.role === "faculty" && " Totals and scores are calculated by the portal and shown under Calculated Results."}
            </p>
            <UpdateStatusLegend cycleName={activeCycleName} />
          </div>
        </div>

        {!isAuthorizedFaculty ? (
          <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
            Sign in with a Faculty account to view your unlocked Excel worksheets.
          </div>
        ) : visibleCategories.length === 0 ? (
          <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted space-y-2">
            <p className="font-semibold text-text-primary">
              No Excel sheets are unlocked for your Faculty account yet.
            </p>
            <p>
              Ask your Department Coordinator or HOD to click{" "}
              <strong>Unlock Sheets</strong> next to your name and grant worksheet access.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleCategories.map((cat) => {
              const modMeta = modules.find((m) => m.code === cat.module);
              const catStatus = getCategoryUpdateStatus(cat, countsByCategory);
              const isWritable = isWritableWorksheetCategory(cat);
              const pendingQuery = openQueryCategoryMap.get(cat.id);
              const catHref = pendingQuery
                ? buildQueryRedirectHref(pendingQuery)
                : `/workbooks/${encodeURIComponent(cat.module)}?category=${encodeURIComponent(
                    cat.id
                  )}`;

              return (
                <div
                  key={cat.id}
                  className={`p-5 rounded-[var(--r-md)] border transition-colors flex flex-col justify-between gap-4 ${
                    pendingQuery
                      ? "bg-semantic-warning-bg/20 border-semantic-warning"
                      : isWritable && !isCalculationSheet(cat)
                      ? updateSurfaceClass(catStatus.state)
                      : "bg-panel-2 border-border hover:border-border-strong"
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-badge-bg text-badge-fg">
                        {cat.module}
                      </span>
                      {pendingQuery ? (
                        <span className="px-2 py-0.5 rounded-full border border-semantic-warning-border bg-semantic-warning-bg text-semantic-warning text-[11px] font-bold">
                          ⚠ Mistake Flagged
                        </span>
                      ) : isCalculationSheet(cat) ? (
                        <span className="text-[11px] font-semibold text-text-muted">
                          Calculates by itself
                        </span>
                      ) : isWritable ? (
                        <UpdateStatusBadge
                          status={catStatus}
                          showCounts
                          noun="records"
                        />
                      ) : (
                        <span className="text-[11px] font-semibold text-text-muted">
                          Guidance Sheet
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-base font-semibold text-text-primary leading-snug">
                      {cat.name}
                    </h3>
                    <p className="text-[11px] text-text-muted">
                      {modMeta?.name || "Uploaded Excel Workbook"} · {cat.fields.length} columns
                    </p>
                  </div>

                  <div className="pt-2 border-t border-border flex items-center justify-between">
                    <Link
                      href={catHref}
                      className="text-xs font-bold text-accent-text hover:underline inline-flex items-center gap-1"
                    >
                      <span>
                        {pendingQuery
                          ? "Fix Flagged Row"
                          : isCalculationSheet(cat)
                          ? "View Totals"
                          : "Open / Upload Excel"}
                      </span>
                      <span>→</span>
                    </Link>
                    <span className="text-[11px] text-text-muted tabular-nums">
                      {catStatus.recordCount} rec
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isAuthorizedFaculty && member?.role === "faculty" && <FacultyResultsPanel />}

      {/* Activity Feed */}
      <div className="nirf-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Your Recent Submissions &amp; Edits
            </h2>
            <p className="text-xs text-text-muted">
              Latest updates recorded on your unlocked Excel worksheets
            </p>
          </div>
          <Link href="/audit-logs" className="text-xs font-bold text-accent-text hover:underline">
            Full Audit Log →
          </Link>
        </div>

        {!isAuthorizedFaculty || auditLogs.length === 0 ? (
          <p className="text-xs text-text-muted py-4">
            No submission history logged for your Faculty account yet.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {auditLogs.slice(0, 6).map((log) => (
              <div
                key={log.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="px-2 py-0.5 rounded bg-panel-2 border border-border font-mono text-[11px] font-bold text-accent-text">
                    {log.action}
                  </span>
                  <span className="font-semibold text-text-primary">
                    {categoryById(log.category_id || "")?.name || log.category_id || "Module"}
                  </span>
                </div>
                <span className="text-text-muted tabular-nums">
                  {formatDateTime(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
