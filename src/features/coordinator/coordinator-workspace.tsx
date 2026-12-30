"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePlatform } from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import { QueriesTrackerPanel } from "@/components/queries/queries-tracker-panel";
import { FacultyManagementPanel } from "@/components/staff/faculty-management-panel";
import { HodCoordinatorsPanel } from "@/components/staff/hod-coordinators-panel";
import { ApprovalQueuePanel } from "@/components/pipeline/approval-queue-panel";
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
import { formatDateTime } from "@/lib/format-date";

export function CoordinatorWorkspace() {
  const {
    sessionStatus,
    backendConfigured,
    member,
    members,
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

  const isAuthorizedCoord =
    sessionStatus === "authenticated" &&
    (member?.role === "coordinator" || member?.role === "department_admin");
  const isHodPreview =
    sessionStatus === "authenticated" && member?.role === "department_admin";

  const deptCoordinators = useMemo(
    () =>
      members.filter(
        (m) =>
          m.role === "coordinator" &&
          (!member?.department_id || m.department_id === member.department_id)
      ),
    [members, member?.department_id]
  );
  const [inspectCoordinatorId, setInspectCoordinatorId] = useState<string>("__ALL__");

  const dept = departments.find((d) => d.id === member?.department_id);
  const activeCycleName = cycles.find((c) => c.id === activeCycleId)?.name;

  const targetUserId = isHodPreview
    ? inspectCoordinatorId !== "__ALL__"
      ? inspectCoordinatorId
      : null
    : member?.user_id || null;

  const myAssignedIds = useMemo(
    () =>
      targetUserId
        ? assignments
            .filter((a) => a.user_id === targetUserId)
            .map((a) => a.category_id)
        : [],
    [assignments, targetUserId]
  );

  const [catSearch, setCatSearch] = useState("");
  const visibleCategories = useMemo(() => {
    if (isHodPreview && inspectCoordinatorId === "__ALL__") {
      return categories.filter(
        (c) =>
          c.scope === "verified-department-and-category-assignment" &&
          isWritableWorksheetCategory(c)
      );
    }
    const assignedSet = new Set(myAssignedIds);
    return categories.filter(
      (c) =>
        c.scope === "verified-department-and-category-assignment" &&
        isWritableWorksheetCategory(c) &&
        assignedSet.has(c.id)
    );
  }, [categories, isHodPreview, inspectCoordinatorId, myAssignedIds]);

  const visibleModulesSummary = useMemo(() => {
    const activeCodes = new Set(visibleCategories.map((c) => c.module));
    return modules.filter((m) => activeCodes.has(m.code));
  }, [modules, visibleCategories]);

  const countsByCategory = useMemo(
    () => buildRecordCountByCategoryMap(overview, member?.department_id),
    [overview, member?.department_id]
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
  const overallCoordStatus = useMemo(
    () =>
      getCoordinatorUpdateStatus(
        visibleCategories.map((c) => c.id),
        categoryMap,
        countsByCategory
      ),
    [visibleCategories, categoryMap, countsByCategory]
  );

  const { queries: coordQueries } = usePortalQueries({
    enabled: isAuthorizedCoord,
  });
  const openQueriesByCat = useMemo(() => {
    const map = new Map<string, typeof coordQueries>();
    for (const q of coordQueries) {
      if (q.status !== "open") continue;
      const list = map.get(q.category_id) || [];
      list.push(q);
      map.set(q.category_id, list);
    }
    return map;
  }, [coordQueries]);
  const scopedAssignedRecordCount = useMemo(
    () =>
      isHodPreview && inspectCoordinatorId !== "__ALL__"
        ? visibleCategories.reduce(
            (sum, cat) => sum + (countsByCategory.get(cat.id) || 0),
            0
          )
        : totalCommittedRecords,
    [
      isHodPreview,
      inspectCoordinatorId,
      visibleCategories,
      countsByCategory,
      totalCommittedRecords,
    ]
  );

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      {/* Page Header */}
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
              <PortalIcon name="users" />
              <span>Department NIRF Coordinator Workspace</span>
            </span>
            {dept && (
              <span className="text-xs font-semibold text-accent-text">
                · Department: {dept.code}
              </span>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            Structured Forms, Imports &amp; Assigned Categories
          </h1>
          <p className="text-sm text-text-muted max-w-2xl">
            Collaborate on your department’s centralized dataset using validated web forms or original-format XLSX imports.
          </p>
        </div>

        <div className="shrink-0 self-start">
          <DashboardManualButton manualKey="coordinator" />
        </div>
      </div>

      {!isAuthorizedCoord && (
        <div
          role="status"
          className="nirf-card p-5 bg-semantic-warning-bg border-semantic-warning-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-semantic-warning"
        >
          <div className="flex items-start gap-3">
            <span className="text-lg shrink-0 mt-0.5">
              <PortalIcon name="lock" />
            </span>
            <div>
              <p className="font-bold text-sm">
                {backendConfigured
                  ? "Coordinator Authentication Required"
                  : "Supabase Backend Environment Not Configured"}
              </p>
              <p className="mt-0.5 text-text-primary">
                Sign in at{" "}
                <Link href="/coordinator/login" className="font-bold text-accent-text underline underline-offset-4">
                  /coordinator/login
                </Link>{" "}
                to view your assigned categories, import Excel workbooks, or enter/edit records.
              </p>
            </div>
          </div>
          <Link
            href="/coordinator/login"
            className="nirf-btn nirf-btn-primary text-xs shrink-0"
          >
            <span>Coordinator Sign In</span>
            <PortalIcon name="arrow" />
          </Link>
        </div>
      )}

      {dataError && (
        <div
          role="alert"
          className="nirf-card p-4 bg-semantic-error-bg border-semantic-error-border text-xs text-semantic-error flex items-center justify-between gap-3"
        >
          <span>{dataError}</span>
          <button
            type="button"
            onClick={() => void refreshWorkspace()}
            className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="nirf-card border-border-strong bg-panel-2 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-accent-text">
              Assigned Categories
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="grid" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-accent-display tabular-nums">
            {isAuthorizedCoord ? visibleCategories.length : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Assigned by Department HOD
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Records in Scope
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="db" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-text-primary tabular-nums">
            {isAuthorizedCoord ? scopedAssignedRecordCount.toLocaleString() : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Shared department database records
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
            {isAuthorizedCoord ? auditLogs.length : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Logged additions, edits &amp; imports
          </p>
        </div>
      </div>

      {/* Coordinator Approval Queue */}
      {isAuthorizedCoord && member?.role === "coordinator" && (
        <ApprovalQueuePanel reviewerRole="coordinator" />
      )}

      {/* Reviewer Mistake Queries Inbox */}
      {isAuthorizedCoord && (
        <QueriesTrackerPanel
          mode="coordinator"
          title="Queries & Mistakes Flagged for You"
          subtitle="Sent by Dean, Super Admin, or HOD. Click Fix Mistake in Sheet to jump directly to that exact wrong section and row."
        />
      )}

      {/* HOD sees the department's Coordinators here; a Coordinator manages their own Faculty here. */}
      {isAuthorizedCoord && isHodPreview && <HodCoordinatorsPanel />}
      {isAuthorizedCoord && !isHodPreview && (
        <FacultyManagementPanel actorRole="coordinator" />
      )}

      {/* Assigned Categories Grid */}
      <div className="nirf-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-text-primary">
                {isHodPreview
                  ? inspectCoordinatorId === "__ALL__"
                    ? `Department Source Categories (${visibleCategories.length})`
                    : `Coordinator Assigned Categories (${visibleCategories.length})`
                  : `Your Assigned Source Categories (${visibleCategories.length})`}
              </h2>
              {isAuthorizedCoord && visibleCategories.length > 0 && (
                <UpdateStatusBadge
                  status={overallCoordStatus}
                  showCounts
                  noun="sheets"
                />
              )}
            </div>
            <p className="text-xs text-text-muted">
              Open any category to inspect existing records, import XLSX data, or add/edit via structured forms
            </p>
            <UpdateStatusLegend cycleName={activeCycleName} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isHodPreview && deptCoordinators.length > 0 && (
              <select
                value={inspectCoordinatorId}
                onChange={(e) => setInspectCoordinatorId(e.target.value)}
                aria-label="Inspect coordinator assignments"
                className="nirf-input min-h-[36px] text-xs sm:w-56"
              >
                <option value="__ALL__">
                  All Department Sheets ({categories.filter((c) => c.scope === "verified-department-and-category-assignment" && isWritableWorksheetCategory(c)).length})
                </option>
                {deptCoordinators.map((coord) => {
                  const count = assignments.filter(
                    (a) => a.user_id === coord.user_id && Boolean(categoryMap.get(a.category_id))
                  ).length;
                  return (
                    <option key={coord.user_id} value={coord.user_id}>
                      {coord.full_name} ({count} sheets)
                    </option>
                  );
                })}
              </select>
            )}
            {visibleCategories.length > 6 && (
              <input
                type="search"
                value={catSearch}
                onChange={(e) => setCatSearch(e.target.value)}
                placeholder={`Filter ${visibleCategories.length} categories...`}
                aria-label="Filter assigned categories"
                className="nirf-input min-h-[36px] text-xs sm:w-64"
              />
            )}
          </div>
        </div>

        {isAuthorizedCoord && visibleModulesSummary.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 pb-2 border-b border-border">
            <span className="text-xs font-bold text-text-muted">
              Assigned Excel Modules ({visibleModulesSummary.length}):
            </span>
            {visibleModulesSummary.map((m) => (
              <Link
                key={m.code}
                href={`/workbooks/${encodeURIComponent(m.code)}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-panel-2 border border-border text-accent-text hover:border-border-strong transition-colors"
                title={m.name}
              >
                <span>{m.code}</span>
              </Link>
            ))}
          </div>
        )}

        {!isAuthorizedCoord ? (
          <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
            Sign in as a Department NIRF Coordinator to see your department’s assigned categories.
          </div>
        ) : visibleCategories.length === 0 ? (
          <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
            No categories have been assigned to your coordinator account yet. Contact your Department HOD to assign categories.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[640px] overflow-y-auto pr-1">
            {visibleCategories
              .filter((cat) => {
                const q = catSearch.trim().toLowerCase();
                return !q || `${cat.module} ${cat.name} ${cat.description}`.toLowerCase().includes(q);
              })
              .map((cat) => {
              const catStatus = getCategoryUpdateStatus(cat, countsByCategory);
              const isWritable = isWritableWorksheetCategory(cat);
              const catOpenQueries = openQueriesByCat.get(cat.id) || [];
              const firstQueryHref =
                catOpenQueries.length > 0
                  ? buildQueryRedirectHref(catOpenQueries[0])
                  : `/workbooks/${cat.module}?category=${encodeURIComponent(cat.id)}`;
              return (
                <div
                  key={cat.id}
                  className={`nirf-card nirf-card-interactive p-5 flex flex-col justify-between ${
                    catOpenQueries.length > 0
                      ? "border-semantic-warning-border bg-semantic-warning-bg/20"
                      : isWritable
                      ? updateSurfaceClass(catStatus.state)
                      : "bg-panel-2"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
                        {cat.module}
                      </span>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {catOpenQueries.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold border bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning tabular-nums">
                            {catOpenQueries.length} Query{catOpenQueries.length === 1 ? "" : "s"}
                          </span>
                        )}
                        {isWritable && <UpdateStatusBadge status={catStatus} />}
                        {!catStatus.missingSheets && (
                          <span className="text-xs font-bold text-text-muted tabular-nums">
                            {catStatus.recordCount} rec
                          </span>
                        )}
                      </div>
                    </div>
                    <h3 className="text-sm font-bold text-text-primary">
                      {cat.name}
                    </h3>
                    <p className="text-xs text-text-muted mt-1 line-clamp-2">
                      {catOpenQueries.length > 0
                        ? `Query: ${catOpenQueries[0].message}`
                        : cat.description}
                    </p>
                  </div>
                  <div className="pt-4 mt-4 border-t border-border">
                    <Link
                      href={firstQueryHref}
                      className="nirf-btn nirf-btn-primary w-full text-xs"
                    >
                      <span>
                        {catOpenQueries.length > 0
                          ? "Fix Flagged Mistake →"
                          : "Open Forms & Records"}
                      </span>
                      {catOpenQueries.length === 0 && <PortalIcon name="arrow" />}
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Personal Activity Table */}
      <div className="nirf-card p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-text-primary">
            Your Activity &amp; Audit History
          </h2>
          <Link href="/audit-logs" className="text-xs font-bold text-accent-text hover:underline">
            Full Audit Log →
          </Link>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-text-muted py-4">
            {isAuthorizedCoord
              ? "No personal activity recorded yet."
              : "Sign in to view your activity log."}
          </p>
        ) : (
          <div className="table-scroll rounded-[var(--r-md)] border border-border">
            <table className="nirf-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Category</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.slice(0, 6).map((a) => (
                  <tr key={a.id}>
                    <td className="font-mono text-text-muted">
                      {formatDateTime(a.created_at)}
                    </td>
                    <td className="font-bold text-accent-text">
                      {a.action}
                    </td>
                    <td>
                      {categoryById(a.category_id || "")?.name || "Department"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
