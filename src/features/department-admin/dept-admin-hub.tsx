"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { usePlatform } from "@/context/platform-context";
import { fetchPortalJson } from "@/lib/query-client";
import { PortalIcon } from "@/components/landing/portal-theme";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import { NirfModal, NirfPasswordInput } from "@/components/ui/nirf-ui";
import type { TemplateUpdateTarget } from "@/components/ui/template-update-modal";
import { LiveFormulaPanel } from "@/components/ui/live-formula-panel";
import { QueriesTrackerPanel } from "@/components/queries/queries-tracker-panel";
import { FacultyManagementPanel } from "@/components/staff/faculty-management-panel";
import { ApprovalQueuePanel } from "@/components/pipeline/approval-queue-panel";

const TemplateUpdateModal = dynamic(
  () => import("@/components/ui/template-update-modal").then((m) => m.TemplateUpdateModal),
  { ssr: false }
);
import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";
import {
  buildRecordCountByCategoryMap,
  getCategoryUpdateStatus,
  getCoordinatorUpdateStatus,
  getModuleUpdateStatus,
  isWritableWorksheetCategory,
  updateStatusText,
} from "@/features/portal/update-status";
import {
  UpdateStatusBadge,
  UpdateStatusLegend,
  updatePillClass,
  updateSurfaceClass,
} from "@/components/ui/update-status-badge";
import { formatDateTime } from "@/lib/format-date";

export function DepartmentAdminHub() {
  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    cycles,
    activeCycleId,
    overview,
    members,
    assignments,
    auditLogs,
    modules,
    categories,
    categoryById,
    refreshWorkspace,
    totalCommittedRecords,
    dataError,
  } = usePlatform();

  const isAuthorizedHod =
    sessionStatus === "authenticated" && member?.role === "department_admin";

  const dept = departments.find((d) => d.id === member?.department_id);
  const activeCycleName = cycles.find((c) => c.id === activeCycleId)?.name;
  const deptCategories = categories.filter(
    (c) =>
      c.scope === "verified-department-and-category-assignment" &&
      !["guidance", "analytics"].includes(c.view)
  );
  const deptCoordinators = members.filter((m) => m.role === "coordinator");
  const deptFaculty = members.filter((m) => m.role === "faculty");

  const countsByCategory = useMemo(
    () => buildRecordCountByCategoryMap(overview, member?.department_id),
    [overview, member?.department_id]
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const [inviteOpen, setInviteOpen] = useState(false);
  const [assignMemberId, setAssignMemberId] = useState<string | null>(null);
  const [catSearch, setCatSearch] = useState("");
  const [assignCatIds, setAssignCatIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState("");
  const [invName, setInvName] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invPassword, setInvPassword] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [activationLink, setActivationLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [updateTemplateTarget, setUpdateTemplateTarget] =
    useState<TemplateUpdateTarget | null>(null);

  const moduleEvalSignature = modules
    .map((m) => `${m.code}:${m.updatedAt || m.sha256 || ""}`)
    .join("|");

  const evalQuery = useQuery({
    queryKey: [
      "portal",
      "evaluate_all",
      {
        cycle: activeCycleId || "",
        department: member?.department_id || "",
        sig: moduleEvalSignature,
        totalCommittedRecords,
      },
    ],
    enabled: isAuthorizedHod && modules.length > 0,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams({ action: "evaluate_all" });
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (member?.department_id) qs.set("department", member.department_id);
      return fetchPortalJson<{ reports?: ModuleEvaluationReport[] }>(
        `/api/portal?${qs.toString()}`,
        signal
      );
    },
  });
  const evalReports = evalQuery.data?.reports || [];
  const evalLoading = evalQuery.isFetching && evalReports.length === 0;

  const handleInviteCoordinator = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    setInviteError(null);
    setActivationLink(null);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: invName.trim(),
          email: invEmail.trim(),
          role: "coordinator",
          department: member?.department_id || "",
          password: invPassword.trim(),
        }),
      });
      const json = await res.json();
      if (res.status === 401) {
        void refreshWorkspace();
        throw new Error(
          json.error || "Session expired or changed in another tab. Please sign in again."
        );
      }
      if (!res.ok) throw new Error(json.error || "Failed to invite coordinator.");

      if (json.activationLink && !json.emailDispatched) {
        setActivationLink(json.activationLink);
        setInvName("");
        setInvEmail("");
        setInvPassword("");
        setBanner({
          tone: "success",
          text: "Coordinator account created! Share the activation link below.",
        });
        await refreshWorkspace();
        return;
      }

      setInviteOpen(false);
      setInvName("");
      setInvEmail("");
      setInvPassword("");
      setBanner({
        tone: "success",
        text: json.directPasswordSet
          ? "Coordinator account provisioned and activated immediately."
          : "Department coordinator invitation dispatched via Supabase Auth.",
      });
      await refreshWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invitation failed.";
      setInviteError(msg);
      setBanner({ tone: "error", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const openAssignModalForCoordinator = (userId: string) => {
    const existing = assignments
      .filter((a) => a.user_id === userId)
      .map((a) => a.category_id);
    setAssignCatIds(existing);
    setAssignSearch("");
    setAssignMemberId(userId);
  };

  const handleAssignCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignMemberId) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assignment.sync",
          data: { user_id: assignMemberId, category_ids: assignCatIds },
        }),
      });
      const json = await res.json();
      if (res.status === 401) {
        void refreshWorkspace();
        throw new Error(json.error || "Session expired. Please sign in again.");
      }
      if (!res.ok) throw new Error(json.error || "Assignment rejected.");
      setAssignMemberId(null);
      setBanner({
        tone: "success",
        text: `Updated coordinator access (${assignCatIds.length} worksheet${assignCatIds.length === 1 ? "" : "s"} assigned).`,
      });
      await refreshWorkspace();
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Assignment failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const [toggleBusyId, setToggleBusyId] = useState<string | null>(null);

  const handleToggleCoordinatorActive = async (
    userId: string,
    fullName: string,
    currentlyActive: boolean
  ) => {
    const nextActive = !currentlyActive;
    const verb = nextActive ? "Enable" : "Disable";
    if (
      !window.confirm(
        `${verb} coordinator account for "${fullName}"? Audit history is preserved.`
      )
    ) {
      return;
    }
    setToggleBusyId(userId);
    setBanner(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: nextActive ? "member.enable" : "member.disable",
          data: { user_id: userId },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          tone: "error",
          text: json.error || `Unable to ${verb.toLowerCase()} account.`,
        });
        return;
      }
      setBanner({
        tone: "success",
        text: `Coordinator account "${fullName}" ${nextActive ? "enabled" : "disabled"}.`,
      });
      await refreshWorkspace();
    } catch {
      setBanner({
        tone: "error",
        text: `Network error while trying to ${verb.toLowerCase()} account.`,
      });
    } finally {
      setToggleBusyId(null);
    }
  };

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      {/* Page Header */}
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
              <PortalIcon name="inst" />
              <span>Department Admin / HOD Portal</span>
            </span>
            {dept && (
              <span className="text-xs font-semibold text-accent-text">
                · Locked Scope: {dept.code} ({dept.name})
              </span>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            {dept ? `${dept.code} Department NIRF Workspace` : "Department Administration Workspace"}
          </h1>
          <p className="text-sm text-text-muted">
            Provision department coordinators, assign departmental data categories, import datasets, and maintain records directly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start">
          <DashboardManualButton manualKey="department_admin" />
          {isAuthorizedHod && (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="nirf-btn nirf-btn-primary text-xs shrink-0"
            >
              <PortalIcon name="users" />
              <span>Add Coordinator</span>
            </button>
          )}
        </div>
      </div>

      {!isAuthorizedHod && (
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
                  ? "Department Admin / HOD Authentication Required"
                  : "Supabase Backend Environment Not Configured"}
              </p>
              <p className="mt-0.5 text-text-primary">
                Sign in at{" "}
                <Link href="/department-admin/login" className="font-bold text-accent-text underline underline-offset-4">
                  /department-admin/login
                </Link>{" "}
                to manage your department’s coordinators and records.
              </p>
            </div>
          </div>
          <Link
            href="/department-admin/login"
            className="nirf-btn nirf-btn-primary text-xs shrink-0"
          >
            <span>HOD Sign In</span>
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

      {banner && (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          className={`nirf-card p-4 text-xs font-semibold flex items-center justify-between gap-3 ${
            banner.tone === "success"
              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
          }`}
        >
          <div className="flex items-center gap-2">
            <PortalIcon name={banner.tone === "success" ? "check" : "shield"} />
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Close alert"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-[var(--r-sm)] hover:bg-row-hover"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="nirf-card border-border-strong bg-panel-2 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-accent-text">
              Department Records
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="db" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-accent-display tabular-nums">
            {isAuthorizedHod ? totalCommittedRecords.toLocaleString() : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Owned by your department only
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Coordinators &amp; Faculty
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="users" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-text-primary tabular-nums">
            {isAuthorizedHod ? `${deptCoordinators.length} / ${deptFaculty.length}` : "—"}
          </div>
          <p className="text-xs text-text-muted">
            {isAuthorizedHod
              ? `${deptCoordinators.length} Coordinator(s) · ${deptFaculty.length} Faculty`
              : "No fixed account cap"}
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Department Input Categories
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="grid" />
            </span>
          </div>
          <div className="my-2 font-display text-4xl font-bold text-text-primary tabular-nums">
            {deptCategories.length}
          </div>
          <p className="text-xs text-text-muted">
            Assignable across coordinators
          </p>
        </div>
      </div>

      {/* Coordinators Table */}
      <div className="nirf-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Department NIRF Coordinators
            </h2>
            <p className="text-xs text-text-muted">
              Coordinators inherit your department ID automatically and access only assigned categories
            </p>
            <UpdateStatusLegend cycleName={activeCycleName} />
          </div>
        </div>

        {!isAuthorizedHod ? (
          <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
            Sign in as Department Admin / HOD to manage department coordinators.
          </div>
        ) : deptCoordinators.length === 0 ? (
          <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
            No coordinators provisioned for your department yet. Invite coordinators to begin distributed data collection.
          </div>
        ) : (
          <div className="table-scroll rounded-[var(--r-md)] border border-border">
            <table className="nirf-table">
              <thead>
                <tr>
                  <th>Coordinator</th>
                  <th>Assigned Categories</th>
                  <th>Update Status</th>
                  <th>Account</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {deptCoordinators.map((c) => {
                  const userAssignments = assignments.filter(
                    (a) => a.user_id === c.user_id && Boolean(categoryMap.get(a.category_id))
                  );
                  const coordStatus = getCoordinatorUpdateStatus(
                    userAssignments.map((a) => a.category_id),
                    categoryMap,
                    countsByCategory
                  );
                  return (
                    <tr key={c.user_id}>
                      <td className="font-bold text-text-primary">
                        {c.full_name}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {userAssignments.length === 0 ? (
                            <span className="px-2 py-0.5 rounded border border-semantic-error-border bg-semantic-error-bg text-semantic-error font-semibold text-xs">
                              None assigned
                            </span>
                          ) : (
                            userAssignments.map((a) => {
                              const cat = categoryById(a.category_id);
                              const catStatus = getCategoryUpdateStatus(
                                cat || { id: a.category_id },
                                countsByCategory
                              );
                              return (
                                <span
                                  key={a.category_id}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-semibold text-xs ${updatePillClass(
                                    catStatus.state
                                  )}`}
                                  title={`${cat?.name || a.category_id}: ${catStatus.label} (${catStatus.recordCount} rec)`}
                                >
                                  <span>{cat?.name || a.category_id}</span>
                                  {!catStatus.missingSheets && (
                                    <span className="font-mono text-[10px] opacity-85">
                                      ({catStatus.recordCount})
                                    </span>
                                  )}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </td>
                      <td>
                        <UpdateStatusBadge
                          status={coordStatus}
                          showCounts
                          noun="sheets"
                          unassignedLabel="Not Updated"
                        />
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                            c.is_active
                              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                          }`}
                        >
                          <PortalIcon name={c.is_active ? "check" : "lock"} />
                          <span>{c.is_active ? "Active" : "Disabled"}</span>
                        </span>
                      </td>
                      <td className="text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => openAssignModalForCoordinator(c.user_id)}
                          className="text-accent-text font-bold hover:underline inline-flex items-center gap-1"
                        >
                          <PortalIcon name="grid" />
                          <span>Assign Categories</span>
                        </button>
                        <button
                          type="button"
                          disabled={toggleBusyId === c.user_id}
                          onClick={() =>
                            void handleToggleCoordinatorActive(
                              c.user_id,
                              c.full_name,
                              c.is_active
                            )
                          }
                          className={`${
                            c.is_active ? "text-semantic-error" : "text-semantic-info"
                          } font-bold hover:underline inline-flex items-center gap-1 disabled:opacity-50`}
                        >
                          <PortalIcon name={c.is_active ? "lock" : "check"} />
                          <span>
                            {toggleBusyId === c.user_id
                              ? c.is_active
                                ? "Disabling..."
                                : "Enabling..."
                              : c.is_active
                              ? "Disable"
                              : "Enable"}
                          </span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Department Faculty Accounts & Sheet Unlocking */}
      <FacultyManagementPanel actorRole="department_admin" />

      {/* HOD Verification Queue */}
      {isAuthorizedHod && <ApprovalQueuePanel reviewerRole="department_admin" />}

      {/* Coordinator Correction Queries Tracker */}
      {isAuthorizedHod && (
        <QueriesTrackerPanel
          mode="reviewer"
          title={`Department Coordinator Queries (${dept?.code || "HOD"})`}
          subtitle="Track mistakes raised by HOD, Dean, or Super Admin for your department and verify Coordinator fixes."
        />
      )}

      {/* Department Excel Modules & Scoped Template Updates */}
      {isAuthorizedHod && (
        <div className="nirf-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Department Excel Modules ({modules.length})
              </h2>
              <p className="text-xs text-text-muted">
                Ordered modules allocated to {dept?.code || "your department"}. Update templates dedicated to your department or open worksheets to import/edit records.
              </p>
            </div>
            <UpdateStatusLegend cycleName={activeCycleName} />
          </div>

          {modules.length === 0 ? (
            <p className="text-xs text-text-muted py-4">
              No Excel modules allocated to your department yet. Ask Super Admin to allocate a workbook.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[420px] overflow-y-auto pr-1">
              {modules.map((m) => {
                const modCats = categories.filter((c) => c.module === m.code);
                const modStatus = getModuleUpdateStatus(modCats, countsByCategory);
                const canHodUpdate =
                  Array.isArray(m.departmentIds) &&
                  m.departmentIds.length === 1 &&
                  m.departmentIds[0] === member?.department_id;
                return (
                  <div
                    key={m.code}
                    className={`p-4 rounded-[var(--r-sm)] border flex flex-col justify-between gap-3 text-xs ${updateSurfaceClass(
                      modStatus.state
                    )}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
                          {m.code}
                        </span>
                        <UpdateStatusBadge
                          status={modStatus}
                          showCounts
                          noun="sheets"
                        />
                      </div>
                      <p className="font-bold text-text-primary text-sm truncate">
                        {m.name}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
                        <span className="font-mono truncate">{m.filename}</span>
                        <span className="font-semibold shrink-0 tabular-nums">
                          {modStatus.recordCount} rec
                        </span>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
                      <Link
                        href={`/workbooks/${encodeURIComponent(m.code)}`}
                        className="font-bold text-accent-text hover:underline"
                      >
                        Open Worksheets →
                      </Link>
                      {canHodUpdate ? (
                        <button
                          type="button"
                          onClick={() =>
                            setUpdateTemplateTarget({
                              code: m.code,
                              name: m.name,
                              filename: m.filename,
                              weight: m.weight,
                              departmentIds: m.departmentIds,
                            })
                          }
                          className="font-bold text-text-primary hover:text-accent-text hover:underline"
                        >
                          Update Template
                        </button>
                      ) : (
                        <span className="text-[11px] text-text-muted">Shared Institutional</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Live Formula & Column Calculation Summary */}
      {isAuthorizedHod && (
        <LiveFormulaPanel
          reports={evalReports}
          loading={evalLoading}
          compact
          title={`Live Formula & Aggregate Calculations (${dept?.code || "Department"})`}
        />
      )}

      {/* Department Categories Grid */}
      <div className="nirf-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Departmental Source Categories ({deptCategories.length})
            </h2>
            <p className="text-xs text-text-muted">
              Click any category to import XLSX, view department records, or add/edit rows via structured forms
            </p>
          </div>
          {deptCategories.length > 6 && (
            <input
              type="search"
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
              placeholder={`Filter ${deptCategories.length} categories...`}
              aria-label="Filter department categories"
              className="nirf-input min-h-[36px] text-xs sm:w-64"
            />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[640px] overflow-y-auto pr-1">
          {deptCategories
            .filter((cat) => {
              const q = catSearch.trim().toLowerCase();
              return !q || `${cat.module} ${cat.name} ${cat.description}`.toLowerCase().includes(q);
            })
            .map((cat) => {
            const catStatus = getCategoryUpdateStatus(cat, countsByCategory);
            const isWritable = isWritableWorksheetCategory(cat);
            return (
              <Link
                key={cat.id}
                href={`/workbooks/${cat.module}?category=${encodeURIComponent(cat.id)}`}
                className={`nirf-card nirf-card-interactive p-4 flex flex-col justify-between ${
                  isWritable && isAuthorizedHod
                    ? updateSurfaceClass(catStatus.state)
                    : "bg-panel-2"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
                      {cat.module}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isAuthorizedHod && isWritable && (
                        <UpdateStatusBadge status={catStatus} />
                      )}
                      <span className="text-xs font-bold text-text-muted tabular-nums">
                        {!isAuthorizedHod ? "Open" : catStatus.missingSheets ? "" : `${catStatus.recordCount} rec`}
                      </span>
                    </div>
                  </div>
                  <h3 className="text-sm font-bold text-text-primary">
                    {cat.name}
                  </h3>
                  <p className="text-xs text-text-muted mt-1 line-clamp-2">
                    {cat.description}
                  </p>
                </div>
                <div className="pt-3 mt-3 border-t border-border flex items-center justify-between text-xs font-bold text-accent-text">
                  <span>{cat.fields.filter((f) => !f.computed).length} source fields</span>
                  <PortalIcon name="arrow" />
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Department Activity Summary */}
      <div className="nirf-card p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-text-primary">
            Recent Department Activity
          </h2>
          <Link href="/audit-logs" className="text-xs font-bold text-accent-text hover:underline">
            View Full History →
          </Link>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-text-muted py-4">
            {isAuthorizedHod
              ? "No departmental events recorded yet."
              : "Sign in to inspect departmental audit history."}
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

      {/* INVITE COORDINATOR MODAL */}
      <NirfModal
        open={inviteOpen}
        onClose={() => {
          setInviteError(null);
          setActivationLink(null);
          setInvPassword("");
          setInviteOpen(false);
        }}
        title="Invite Department NIRF Coordinator"
        subtitle={`Department is automatically locked to your HOD membership (${dept?.code || "Department"}).`}
        maxWidthClass="max-w-md"
      >
        {inviteError && (
          <div
            role="alert"
            className="mb-4 rounded-[var(--r-sm)] border border-semantic-error-border bg-semantic-error-bg px-3 py-2 text-xs font-semibold text-semantic-error"
          >
            {inviteError}
          </div>
        )}
        {activationLink ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-[var(--r-sm)] border border-semantic-success-border bg-semantic-success-bg p-3 text-semantic-success space-y-2">
              <p className="font-bold">Coordinator account provisioned!</p>
              <p className="text-xs leading-relaxed text-text-primary">
                Supabase email delivery limit was reached, so a direct one-time activation link was generated. Share this link with the coordinator to set their password:
              </p>
              <input
                readOnly
                value={activationLink}
                onClick={(e) => e.currentTarget.select()}
                className="nirf-input font-mono text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(activationLink);
                }}
                className="nirf-btn nirf-btn-secondary text-xs"
              >
                Copy Link
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivationLink(null);
                  setInviteError(null);
                  setInviteOpen(false);
                }}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInviteCoordinator} className="space-y-4 text-xs">
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                Coordinator Full Name
              </label>
              <input
                required
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                className="nirf-input"
              />
            </div>
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                Institutional Email
              </label>
              <input
                type="email"
                required
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                className="nirf-input"
              />
            </div>
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                Option: Set Password Directly (Instant Login)
              </label>
              <NirfPasswordInput
                minLength={8}
                value={invPassword}
                onChange={(e) => setInvPassword(e.target.value)}
                placeholder="Min 8 chars for instant login, or leave blank for link"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setInviteError(null);
                  setActivationLink(null);
                  setInvPassword("");
                  setInviteOpen(false);
                }}
                className="nirf-btn nirf-btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                {busy
                  ? "Provisioning..."
                  : invPassword.trim()
                  ? "Create Active Coordinator"
                  : "Send Invitation"}
              </button>
            </div>
          </form>
        )}
      </NirfModal>

      {/* ASSIGN CATEGORIES MULTI-SELECT MODAL (All Options + Module-wise + Individual) */}
      <NirfModal
        open={Boolean(assignMemberId)}
        onClose={() => setAssignMemberId(null)}
        title={`Assign Categories — ${
          deptCoordinators.find((c) => c.user_id === assignMemberId)?.full_name || "Coordinator"
        }`}
        subtitle="Select All Options, choose Module-wise groups, or pick one or more individual sheets"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleAssignCategory} className="space-y-4 text-xs">
          {(() => {
            const allDeptIds = deptCategories.map((c) => c.id);
            const allSelected =
              allDeptIds.length > 0 &&
              allDeptIds.every((id) => assignCatIds.includes(id));

            const coordPreviewStatus = getCoordinatorUpdateStatus(
              assignCatIds,
              categoryMap,
              countsByCategory
            );

            const toggleAllOptions = () => {
              setAssignCatIds(allSelected ? [] : allDeptIds);
            };

            const q = assignSearch.trim().toLowerCase();
            const groupedModules = modules
              .map((m) => ({
                module: m,
                allModCats: deptCategories.filter((c) => c.module === m.code),
                cats: deptCategories.filter(
                  (c) =>
                    c.module === m.code &&
                    (!q || `${c.module} ${m.name} ${c.name}`.toLowerCase().includes(q))
                ),
              }))
              .filter((g) => g.cats.length > 0);

            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-[var(--r-sm)] border border-border bg-panel-2">
                  <UpdateStatusLegend cycleName={activeCycleName} />
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-text-muted">
                      Coordinator Scope:
                    </span>
                    <UpdateStatusBadge
                      status={coordPreviewStatus}
                      showCounts
                      noun="sheets"
                      unassignedLabel="Not Assigned"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-[var(--r-sm)] border border-border-strong bg-bg-2">
                  <label className="flex items-center gap-2 font-bold text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAllOptions}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <span>All Options (Select All {allDeptIds.length} Sheets)</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-badge-bg text-badge-fg font-bold tabular-nums">
                      {assignCatIds.length} / {allDeptIds.length} selected
                    </span>
                    {assignCatIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAssignCatIds([])}
                        className="font-bold text-semantic-error hover:underline"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                </div>

                {deptCategories.length > 6 && (
                  <input
                    type="search"
                    value={assignSearch}
                    onChange={(e) => setAssignSearch(e.target.value)}
                    placeholder="Filter by module code or worksheet name..."
                    aria-label="Filter assignable categories"
                    className="nirf-input min-h-[36px] text-xs"
                  />
                )}

                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {groupedModules.length === 0 ? (
                    <p className="text-center text-text-muted py-6">
                      No matching worksheets found for your department.
                    </p>
                  ) : (
                    groupedModules.map(({ module: mod, allModCats, cats }) => {
                      const modCatIds = cats.map((c) => c.id);
                      const modSelectedCount = modCatIds.filter((id) =>
                        assignCatIds.includes(id)
                      ).length;
                      const allModSelected = modSelectedCount === modCatIds.length;
                      const modStatus = getModuleUpdateStatus(
                        allModCats,
                        countsByCategory
                      );

                      const toggleModule = () => {
                        setAssignCatIds((prev) =>
                          allModSelected
                            ? prev.filter((id) => !modCatIds.includes(id))
                            : Array.from(new Set([...prev, ...modCatIds]))
                        );
                      };

                      return (
                        <div
                          key={mod.code}
                          className={`rounded-[var(--r-sm)] border overflow-hidden ${updateSurfaceClass(
                            modStatus.state
                          )}`}
                        >
                          <div className="px-3 py-2.5 bg-bg-2 border-b border-border flex flex-wrap items-center justify-between gap-2">
                            <label className="flex items-center gap-2 font-bold text-text-primary cursor-pointer min-w-0">
                              <input
                                type="checkbox"
                                checked={allModSelected}
                                onChange={toggleModule}
                                className="h-4 w-4 accent-[var(--accent)] shrink-0"
                              />
                              <span className="font-mono px-1.5 py-0.5 rounded bg-badge-bg text-badge-fg shrink-0">
                                {mod.code}
                              </span>
                              <span className="truncate">{mod.name} (Module-wise)</span>
                            </label>
                            <div className="flex items-center gap-2 shrink-0">
                              <UpdateStatusBadge
                                status={modStatus}
                                showCounts
                                noun="sheets"
                              />
                              <span className="text-[11px] font-bold text-text-muted tabular-nums">
                                {modSelectedCount}/{modCatIds.length} sel
                              </span>
                            </div>
                          </div>

                          <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {cats.map((c) => {
                              const checked = assignCatIds.includes(c.id);
                              const catStatus = getCategoryUpdateStatus(
                                c,
                                countsByCategory
                              );
                              const isWritable = isWritableWorksheetCategory(c);
                              return (
                                <label
                                  key={c.id}
                                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--r-sm)] border cursor-pointer transition-colors ${
                                    isWritable
                                      ? updateSurfaceClass(catStatus.state)
                                      : "border-border bg-panel"
                                  } ${
                                    checked
                                      ? "ring-1 ring-[var(--accent)] text-text-primary font-semibold"
                                      : "text-text-muted hover:opacity-95"
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        setAssignCatIds((prev) =>
                                          e.target.checked
                                            ? Array.from(new Set([...prev, c.id]))
                                            : prev.filter((id) => id !== c.id)
                                        );
                                      }}
                                      className="h-3.5 w-3.5 accent-[var(--accent)] shrink-0"
                                    />
                                    <span className="truncate">{c.name}</span>
                                  </span>
                                  {isWritable ? (
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap shrink-0 tabular-nums ${updatePillClass(
                                        catStatus.state
                                      )}`}
                                    >
                                      {updateStatusText(catStatus)}
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 rounded border border-border bg-panel-2 text-[10px] font-semibold text-text-muted shrink-0">
                                      Guide
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-border">
                  <button
                    type="button"
                    onClick={() => setAssignMemberId(null)}
                    className="nirf-btn nirf-btn-ghost text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="nirf-btn nirf-btn-primary text-xs"
                  >
                    {busy ? "Saving..." : `Save Assignments (${assignCatIds.length})`}
                  </button>
                </div>
              </>
            );
          })()}
        </form>
      </NirfModal>

      <TemplateUpdateModal
        target={updateTemplateTarget}
        onClose={() => setUpdateTemplateTarget(null)}
        cycleId={activeCycleId || cycles[0]?.id || ""}
        onUpdated={(msg) => {
          setBanner({ tone: "success", text: msg });
          void refreshWorkspace();
        }}
      />
    </div>
  );
}
