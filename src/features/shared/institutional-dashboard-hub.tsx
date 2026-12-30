"use client";

import React, { useMemo, useState, useEffect, useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { usePlatform } from "@/context/platform-context";
import { fetchPortalJson } from "@/lib/query-client";
import {
  MAX_EXCEL_MODULES,
  deriveExcelModuleMeta,
  formatModuleDisplayName,
  groupModulesByDepartment,
  inferDepartmentFromRelativePath,
  isModuleVisibleToDepartment,
  roleNames,
} from "@/features/portal/model";
import {
  buildRecordCountByCategoryMap,
  buildRecordCountByDepartmentMap,
  getCategoryUpdateStatus,
  getCoordinatorUpdateStatus,
  getDepartmentProgress,
  getDepartmentUpdateStatus,
  getModuleUpdateStatus,
  isWritableWorksheetCategory,
  updateStatusText,
  progressBand,
} from "@/features/portal/update-status";
import { updatePillClass } from "@/components/ui/update-status-badge";
import { PortalIcon } from "@/components/landing/portal-theme";
import {
  NirfModal,
  NirfPasswordInput,
  NirfSkeleton,
  useChartTokens,
} from "@/components/ui/nirf-ui";
import {
  UpdateStatusBadge,
  UpdateStatusLegend,
  updateSurfaceClass,
} from "@/components/ui/update-status-badge";
import type { TemplateUpdateTarget } from "@/components/ui/template-update-modal";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import type { ModuleEvaluationReport } from "@/formula-engine/excel-evaluator";
import {
  parseUploadJsonResponse,
  postFormDataWithRetry,
  snapshotExcelFileAsBlob,
} from "@/lib/excel/upload-helper";
import { buildZip } from "@/lib/zip-store";
import { ConsolidatedExportButton } from "./consolidated-export";
import { QueriesTrackerPanel } from "@/components/queries/queries-tracker-panel";
import { SuperAdminPipelinePanel } from "@/components/pipeline/super-admin-pipeline-panel";
import { ApprovalQueuePanel } from "@/components/pipeline/approval-queue-panel";
import { formatDateTime } from "@/lib/format-date";

/** Department progress bar colours: complete, 50-99%, below 50%. */
const PROGRESS_COLORS = { complete: "#2f7d32", partial: "#d97706", low: "#dc2626" } as const;

/** NIRF parameter order used inside each department: TLR, RP, GO, OI, PR, then anything else. */
const NIRF_CRITERIA_ORDER: Array<[RegExp, number]> = [
  [/(^|[^A-Z])TLR([^A-Z]|$)|TEACHING|LEARNING/, 0],
  [/(^|[^A-Z])RP([^A-Z]|$)|RESEARCH/, 1],
  [/(^|[^A-Z])GO([^A-Z]|$)|GRADUATION/, 2],
  [/(^|[^A-Z])OI([^A-Z]|$)|OUTREACH|INCLUSIV/, 3],
  [/(^|[^A-Z])PR([^A-Z]|$)|PERCEPTION/, 4],
];

function nirfCriterionRank(m: { code: string; rawName?: string; filename?: string }): number {
  const codeText = m.code.toUpperCase();
  for (const [re, rank] of NIRF_CRITERIA_ORDER) if (re.test(codeText)) return rank;
  const text = `${m.rawName || ""} ${m.filename || ""}`.toUpperCase();
  for (const [re, rank] of NIRF_CRITERIA_ORDER) if (re.test(text)) return rank;
  return NIRF_CRITERIA_ORDER.length;
}

function sortModulesNirfOrder<T extends { code: string; rawName?: string; filename?: string }>(
  mods: T[]
): T[] {
  return [...mods].sort(
    (a, b) =>
      nirfCriterionRank(a) - nirfCriterionRank(b) ||
      a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" })
  );
}

function excelDownloadName(filename: string | undefined, code: string): string {
  const base = (filename || code).replace(/\.(xlsx|xls|xlsm)$/i, "");
  return `${base.replace(/[\\/:*?"<>|]+/g, "_").trim() || code}.xlsx`;
}

function saveBlobAs(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const LazyBarChart = dynamic(
  () => import("@/components/ui/nirf-bar-chart").then((m) => m.NirfBarChart),
  { ssr: false, loading: () => <NirfSkeleton className="h-64 w-full rounded-[var(--r-md)]" /> }
);

const TemplateUpdateModal = dynamic(
  () => import("@/components/ui/template-update-modal").then((m) => m.TemplateUpdateModal),
  { ssr: false }
);

const RemovedModulesModal = dynamic(
  () => import("./removed-modules-modal").then((m) => m.RemovedModulesModal),
  { ssr: false }
);

const LiveFormulaPanel = dynamic(
  () => import("@/components/ui/live-formula-panel").then((m) => m.LiveFormulaPanel),
  { ssr: false, loading: () => <NirfSkeleton className="h-32 w-full rounded-[var(--r-md)]" /> }
);

interface InstitutionalDashboardProps {
  mode: "super_admin" | "dean";
  /** "home" = the dashboard; "excel-manager" = the Excel & Database Manager page (left menu). */
  view?: "home" | "excel-manager";
}

export function InstitutionalDashboardHub({
  mode,
  view = "home",
}: InstitutionalDashboardProps) {
  const isExcelManager = view === "excel-manager";
  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    cycles,
    activeCycleId,
    activeDepartmentId,
    setActiveDepartmentId,
    overview,
    auditLogs,
    members,
    assignments,
    modules,
    categories,
    categoryById,
    refreshWorkspace,
    getScoreStatus,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
    isLoadingData,
  } = usePlatform();

  const chartTokens = useChartTokens();
  const activeCycleName = cycles.find((c) => c.id === activeCycleId)?.name;

  const isSuperAdmin = mode === "super_admin";
  const isAuthorizedForView =
    sessionStatus === "authenticated" &&
    (member?.role === mode || (mode === "super_admin" && member?.role === "developer"));
  // Dean edits records and may delete Excel modules (2026-12-09), while only Super Admin may create accounts, invite, allocate, or upload modules.
  const canMutate = isAuthorizedForView && isSuperAdmin;
  const canDeleteExcel = isAuthorizedForView && (isSuperAdmin || mode === "dean");

  const selectedScopeDept = activeDepartmentId
    ? departments.find((d) => d.id === activeDepartmentId) || null
    : null;
  const visibleDirectoryMembers = useMemo(
    () => members.filter((m) => m.role !== "developer"),
    [members]
  );
  const scopedDirectoryMembers = selectedScopeDept
    ? visibleDirectoryMembers.filter((m) => m.department_id === selectedScopeDept.id)
    : visibleDirectoryMembers;
  const scopedDirectoryDepts = selectedScopeDept
    ? departments.filter((d) => d.id === selectedScopeDept.id)
    : departments;
  const scopedAuditLogs = selectedScopeDept
    ? auditLogs.filter((l) => l.department_id === selectedScopeDept.id)
    : auditLogs;

  const countsByCategory = useMemo(
    () => buildRecordCountByCategoryMap(overview, selectedScopeDept?.id),
    [overview, selectedScopeDept?.id]
  );
  const countsByDeptMap = useMemo(
    () => buildRecordCountByDepartmentMap(overview),
    [overview]
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
  const emptyCountMap = useMemo(() => new Map<string, number>(), []);

  const scoreStatus = getScoreStatus();

  const [showChartTable, setShowChartTable] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [cycleModalOpen, setCycleModalOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  /** Department chosen inside the export window ("" = all departments, grouped). */
  const [exportDeptId, setExportDeptId] = useState("");
  const [bundleProgress, setBundleProgress] = useState<{
    done: number;
    total: number;
    current: string;
  } | null>(null);
  const [bundleMessage, setBundleMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const bundleCancelRef = useRef(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);

  const [excelFiles, setExcelFiles] = useState<File[]>([]);
  const [excelCode, setExcelCode] = useState("");
  const [excelName, setExcelName] = useState("");
  const [excelWeight, setExcelWeight] = useState("0");
  const [excelScope, setExcelScope] = useState<
    "verified-department-and-category-assignment" | "institutional"
  >("verified-department-and-category-assignment");
  const [excelImportRows, setExcelImportRows] = useState(true);
  const [excelReplaceExisting, setExcelReplaceExisting] = useState(false);
  const [excelCycleId, setExcelCycleId] = useState("");
  const [excelDeptId, setExcelDeptId] = useState("__ALL__");
  const [excelMultiDeptIds, setExcelMultiDeptIds] = useState<string[]>([]);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [removeModuleCode, setRemoveModuleCode] = useState<string | null>(null);
  const [removeAllOpen, setRemoveAllOpen] = useState(false);
  const [removedModulesOpen, setRemovedModulesOpen] = useState(false);
  const [allocateTarget, setAllocateTarget] = useState<{
    code: string;
    name: string;
    departmentIds: string[];
  } | null>(null);
  const [moduleFilter, setModuleFilter] = useState("");
  // Excel modules opened in the department list to show their inside sheets.
  const [openModuleCodes, setOpenModuleCodes] = useState<Set<string>>(new Set());
  const toggleModuleOpen = (code: string) =>
    setOpenModuleCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  const singleFileInputRef = React.useRef<HTMLInputElement>(null);
  const folderInputRef = React.useRef<HTMLInputElement>(null);

  const [deptCode, setDeptCode] = useState("");
  const [deptName, setDeptName] = useState("");
  const [deptError, setDeptError] = useState<string | null>(null);
  const [editDeptError, setEditDeptError] = useState<string | null>(null);
  const [toggleMemberBusyId, setToggleMemberBusyId] = useState<string | null>(null);
  const [cycleName, setCycleName] = useState("");
  const [cycleYear, setCycleYear] = useState("2026");

  const [invName, setInvName] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState<"super_admin" | "dean" | "department_admin" | "coordinator" | "faculty">("department_admin");
  const [invDept, setInvDept] = useState("");
  const [invPassword, setInvPassword] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [activationLink, setActivationLink] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<{
    user_id: string;
    full_name: string;
    role: string;
  } | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<{
    mode: "password_updated" | "recovery_link";
    email: string;
    activationLink?: string;
  } | null>(null);

  const [deleteMemberTarget, setDeleteMemberTarget] = useState<{
    user_id: string;
    full_name: string;
    role: string;
  } | null>(null);
  const [manageDeptsOpen, setManageDeptsOpen] = useState(false);
  const [deptSearch, setDeptSearch] = useState("");
  const [editDeptTarget, setEditDeptTarget] = useState<{
    id: string;
    code: string;
    name: string;
  } | null>(null);
  const [deleteDeptTarget, setDeleteDeptTarget] = useState<{
    id: string;
    code: string;
    name: string;
  } | null>(null);
  const [deleteDeptForce, setDeleteDeptForce] = useState(false);
  const [deleteDeptError, setDeleteDeptError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [updateTemplateTarget, setUpdateTemplateTarget] =
    useState<TemplateUpdateTarget | null>(null);

  const moduleEvalSignature = modules
    .map((m) => `${m.code}:${m.updatedAt || m.sha256 || ""}`)
    .join("|");

  useEffect(() => {
    setExcelCycleId(activeCycleId || cycles[0]?.id || "");
  }, [activeCycleId, cycles]);

  const evalQuery = useQuery({
    queryKey: [
      "portal",
      "evaluate_all",
      {
        cycle: activeCycleId || "",
        department: activeDepartmentId || "",
        sig: moduleEvalSignature,
        totalCommittedRecords,
      },
    ],
    enabled: isAuthorizedForView && modules.length > 0,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams({ action: "evaluate_all" });
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (activeDepartmentId) qs.set("department", activeDepartmentId);
      return fetchPortalJson<{ reports?: ModuleEvaluationReport[] }>(
        `/api/portal?${qs.toString()}`,
        signal
      );
    },
  });
  const evalReports = evalQuery.data?.reports || [];
  const evalLoading = evalQuery.isFetching && evalReports.length === 0;

  const deptById = useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );

  const moduleStats = useMemo(
    () =>
      modules.map((m) => {
        const moduleCats = categories.filter((c) => c.module === m.code);
        const updateStatus = getModuleUpdateStatus(moduleCats, countsByCategory);
        const deptIds = Array.isArray(m.departmentIds) ? m.departmentIds : [];
        const deptSearchText = deptIds
          .map((id) => {
            const d = deptById.get(id);
            return d ? `${d.code} ${d.name}` : "";
          })
          .join(" ");

        return {
          code: m.code,
          name: formatModuleDisplayName(m, departments, !selectedScopeDept),
          cleanName: formatModuleDisplayName(m, departments, false),
          rawName: m.name,
          weight: m.weight,
          filename: m.filename,
          departmentIds: deptIds,
          deptSearchText,
          totalCategories: moduleCats.length,
          inputCategories: updateStatus.totalCount,
          populatedCategories: updateStatus.updatedCount,
          records: updateStatus.recordCount,
          updateStatus,
        };
      }),
    [modules, categories, countsByCategory, departments, deptById, selectedScopeDept]
  );

  const filteredModuleStats = useMemo(() => {
    const q = moduleFilter.trim().toLowerCase();
    if (!q) return moduleStats;
    return moduleStats.filter((m) =>
      `${m.code} ${m.name} ${m.filename} ${m.deptSearchText}`
        .toLowerCase()
        .includes(q)
    );
  }, [moduleStats, moduleFilter]);

  const moduleDeptGroups = useMemo(
    () =>
      groupModulesByDepartment(
        filteredModuleStats,
        departments,
        selectedScopeDept?.id || null
      ),
    [filteredModuleStats, departments, selectedScopeDept?.id]
  );

  useEffect(() => {
    if (exportModalOpen) {
      setExportDeptId(activeDepartmentId || "");
      setBundleMessage(null);
    }
  }, [exportModalOpen, activeDepartmentId]);

  const sortedDepartments = useMemo(
    () =>
      [...departments].sort((a, b) =>
        a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" })
      ),
    [departments]
  );

  const exportDept = exportDeptId
    ? departments.find((d) => d.id === exportDeptId) || null
    : null;

  /** Export window list: one department's files, or every department grouped (shared modules first). */
  const exportGroups = useMemo(() => {
    if (exportDept) {
      return [
        {
          key: exportDept.id,
          label: `${exportDept.code} — ${exportDept.name}`,
          modules: sortModulesNirfOrder(
            moduleStats.filter((m) =>
              isModuleVisibleToDepartment({ departmentIds: m.departmentIds }, exportDept.id)
            )
          ),
        },
      ];
    }
    const groups = groupModulesByDepartment(moduleStats, departments, null).map((g) => ({
      key: g.key,
      label: g.key === "__ALL__" ? "All Departments (shared modules)" : g.label,
      modules: sortModulesNirfOrder(g.modules),
    }));
    return [...groups.filter((g) => g.key === "__ALL__"), ...groups.filter((g) => g.key !== "__ALL__")];
  }, [exportDept, moduleStats, departments]);

  /** Files for a department ZIP: every module that department can see, filtered to its data. */
  const exportJobsForDepartment = (dept: { id: string; code: string }, inFolder: boolean) =>
    sortModulesNirfOrder(
      moduleStats.filter((m) => isModuleVisibleToDepartment({ departmentIds: m.departmentIds }, dept.id))
    ).map((m) => ({
      moduleCode: m.code,
      department: dept,
      path: `${inFolder ? `${dept.code}/` : ""}${dept.code}_${excelDownloadName(m.filename, m.code)}`,
    }));

  const allDepartmentsJobCount = useMemo(
    () =>
      sortedDepartments.reduce(
        (sum, d) =>
          sum +
          moduleStats.filter((m) => isModuleVisibleToDepartment({ departmentIds: m.departmentIds }, d.id))
            .length,
        0
      ),
    [sortedDepartments, moduleStats]
  );

  /** "All Departments" graph: how much of its Excel work each department has updated. */
  const showDeptProgress = !selectedScopeDept && sortedDepartments.length > 0;
  const departmentProgress = useMemo(() => {
    if (!showDeptProgress) return [];
    return sortedDepartments.map((d) => {
      const p = getDepartmentProgress(d.id, modules, categories, countsByDeptMap);
      const band = progressBand(p.percent);
      return {
        ...p,
        code: d.code,
        name: d.name,
        band,
        color: PROGRESS_COLORS[band],
        detail: `${p.sheetsUpdated} of ${p.sheetsTotal} sheets · ${p.modulesUpdated} of ${p.modulesTotal} modules fully updated · ${p.records.toLocaleString()} records`,
      };
    });
  }, [showDeptProgress, sortedDepartments, modules, categories, countsByDeptMap]);

  const formatDeptAllocationLabel = (deptIds: string[]) => {
    if (!deptIds || deptIds.length === 0) return "All Departments";
    const resolved = deptIds
      .map((id) => departments.find((d) => d.id === id))
      .filter((d): d is { id: string; code: string; name: string } => Boolean(d));
    if (resolved.length === 0) return "All Departments";
    if (resolved.length === 1) {
      return `${resolved[0].code} — ${resolved[0].name}`;
    }
    const codes = resolved.map((d) => d.code);
    return codes.length <= 2 ? codes.join(", ") : `${codes.slice(0, 2).join(", ")} +${codes.length - 2}`;
  };

  const handleToggleMemberActive = async (
    userId: string,
    fullName: string,
    currentlyActive: boolean
  ) => {
    const nextActive = !currentlyActive;
    const verb = nextActive ? "Enable" : "Disable";
    if (!window.confirm(`${verb} portal access for "${fullName}"?`)) return;
    setToggleMemberBusyId(userId);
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
        text: `Account "${fullName}" ${nextActive ? "enabled" : "disabled"}.`,
      });
      await refreshWorkspace();
    } catch {
      setBanner({
        tone: "error",
        text: `Network error while trying to ${verb.toLowerCase()} account.`,
      });
    } finally {
      setToggleMemberBusyId(null);
    }
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setDeptError(null);
    setBanner(null);
    const cleanCode = deptCode.replace(/\s+/g, " ").trim().toUpperCase();
    const cleanName = deptName.trim();
    try {
      const res = await fetch("/api/portal/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          code: cleanCode,
          name: cleanName,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create department.");
      setDeptModalOpen(false);
      setDeptCode("");
      setDeptName("");
      setDeptError(null);
      setBanner({
        tone: "success",
        text: json.restored
          ? `Department ${cleanCode} was archived earlier and is active again. Its old records are still archived, and its accounts stay disabled until you enable them.`
          : `Department ${cleanCode} saved in PostgreSQL.`,
      });
      await refreshWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Operation failed.";
      setDeptError(msg);
      setBanner({
        tone: "error",
        text: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDeptTarget) return;
    setBusy(true);
    setEditDeptError(null);
    setBanner(null);
    const cleanCode = editDeptTarget.code.replace(/\s+/g, " ").trim().toUpperCase();
    const cleanName = editDeptTarget.name.trim();
    try {
      const res = await fetch("/api/portal/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          id: editDeptTarget.id,
          code: cleanCode,
          name: cleanName,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update department.");
      setBanner({
        tone: "success",
        text: `Updated department ${cleanCode} — ${cleanName}.`,
      });
      setEditDeptTarget(null);
      setEditDeptError(null);
      await refreshWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Department update failed.";
      setEditDeptError(msg);
      setBanner({
        tone: "error",
        text: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDepartment = async () => {
    if (!deleteDeptTarget) return;
    setBusy(true);
    setDeleteDeptError(null);
    setBanner(null);
    try {
      const res = await fetch("/api/portal/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete",
          id: deleteDeptTarget.id,
          force: deleteDeptForce,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setDeleteDeptError(json.error || "Failed to archive department.");
        return;
      }
      setBanner({
        tone: "success",
        text: `Archived department ${deleteDeptTarget.code} (${deleteDeptTarget.name}): ${Number(json.archivedRecords ?? 0).toLocaleString()} record(s) archived, ${Number(json.disabledMembers ?? 0)} account(s) disabled. Nothing was deleted.`,
      });
      setDeleteDeptTarget(null);
      setDeleteDeptForce(false);
      await refreshWorkspace();
    } catch (err) {
      setDeleteDeptError(
        err instanceof Error ? err.message : "Department could not be archived."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMember = async () => {
    if (!deleteMemberTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete-member",
          userId: deleteMemberTarget.user_id,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to delete member.");
      setBanner({
        tone: "success",
        text: `Deleted account ${deleteMemberTarget.full_name} (${roleNames[deleteMemberTarget.role as keyof typeof roleNames] || deleteMemberTarget.role}).`,
      });
      setDeleteMemberTarget(null);
      await refreshWorkspace();
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Member deletion failed.",
      });
    } finally {
      setBusy(false);
    }
  };


  const handleCreateCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cycle.create",
          data: { name: cycleName.trim(), year: Number(cycleYear) },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create cycle.");
      setCycleModalOpen(false);
      setCycleName("");
      setBanner({ tone: "success", text: "Assessment cycle created." });
      await refreshWorkspace();
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Operation failed.",
      });
    } finally {
      setBusy(false);
    }
  };


  const handleInviteMember = async (e: React.FormEvent) => {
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
          role: invRole,
          department: invRole === "dean" || invRole === "super_admin" ? "" : invDept,
          password: invPassword.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to provision account.");

      if (json.activationLink && !json.emailDispatched) {
        setActivationLink(json.activationLink);
        setInvName("");
        setInvEmail("");
        setInvPassword("");
        setBanner({
          tone: "success",
          text: "Account created! Share the activation link below with the user.",
        });
        await refreshWorkspace();
        return;
      }

      setInviteModalOpen(false);
      setInvName("");
      setInvEmail("");
      setInvPassword("");
      setBanner({
        tone: "success",
        text: json.directPasswordSet
          ? "Account provisioned and activated immediately with the assigned password."
          : "Account invitation dispatched through Supabase Auth.",
      });
      await refreshWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Provisioning failed.";
      setInviteError(msg);
      setBanner({ tone: "error", text: msg });
    } finally {
      setBusy(false);
    }
  };


  const handleResetAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true);
    setResetError(null);
    setResetResult(null);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset-access",
          userId: resetTarget.user_id,
          password: resetPassword.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update account access.");

      setResetResult({
        mode: json.mode,
        email: json.email,
        activationLink: json.activationLink,
      });
      setResetPassword("");
      setBanner({
        tone: "success",
        text:
          json.mode === "password_updated"
            ? `Password updated and confirmed for ${json.email}.`
            : `Recovery activation link generated for ${json.email}.`,
      });
      await refreshWorkspace();
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "Access reset failed.");
    } finally {
      setBusy(false);
    }
  };


  const getFileSelectionKey = (file: File) =>
    `${(file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name}::${file.size}`;

  const getSingleDeptCodeHint = () => {
    if (excelDeptId && excelDeptId !== "__ALL__" && excelDeptId !== "__MULTI__") {
      return departments.find((d) => d.id === excelDeptId)?.code || null;
    }
    if (excelDeptId === "__MULTI__" && excelMultiDeptIds.length === 1) {
      return departments.find((d) => d.id === excelMultiDeptIds[0])?.code || null;
    }
    return null;
  };

  const resolveFolderDeptMap = (files: File[]) => {
    if (excelScope === "institutional" || excelDeptId !== "__ALL__" || files.length <= 5) {
      return new Map<number, { id: string; code: string }>();
    }
    const hits = files.map((f) =>
      inferDepartmentFromRelativePath(
        (f as File & { webkitRelativePath?: string }).webkitRelativePath,
        departments
      )
    );
    const distinctDeptIds = new Set(hits.filter(Boolean).map((d) => d!.id));
    const map = new Map<number, { id: string; code: string }>();
    if (distinctDeptIds.size >= 2) {
      hits.forEach((d, idx) => {
        if (d) map.set(idx, { id: d.id, code: d.code });
      });
    }
    return map;
  };

  const computeBatchMeta = (
    files: File[],
    folderDeptMap: Map<number, { id: string; code: string }>
  ) => {
    const used = new Set(modules.map((m) => m.code.toUpperCase()));
    const defaultDeptHint = getSingleDeptCodeHint();
    return files.map((file, idx) => {
      const deptHint = folderDeptMap.get(idx)?.code || defaultDeptHint;
      const meta = deriveExcelModuleMeta(file.name, used, deptHint);
      used.add(meta.code.toUpperCase());
      return meta;
    });
  };

  const addSelectedFiles = (list: FileList | File[] | null) => {
    if (!list || list.length === 0) return;
    const picked = Array.from(list).filter(
      (f) => /\.(xlsx|xls|xlsm)$/i.test(f.name) && !f.name.startsWith("~$")
    );
    if (picked.length === 0) {
      setExcelError("No valid Excel workbooks (.xlsx / .xls) found in that selection or folder.");
      return;
    }
    const existingKeys = new Set(excelFiles.map(getFileSelectionKey));
    const uniqueNew = picked.filter((f) => !existingKeys.has(getFileSelectionKey(f)));
    const remainingSlots = Math.max(0, MAX_EXCEL_MODULES - modules.length);
    if (remainingSlots === 0 && !excelReplaceExisting) {
      setExcelError(
        `Excel module limit reached (${modules.length} / ${MAX_EXCEL_MODULES}). Remove an unused module or enable replace mode.`
      );
      return;
    }

    let warning: string | null = null;
    const maxQueueAllowed = Math.max(remainingSlots, 1);
    let combined = [...excelFiles, ...uniqueNew];
    if (combined.length > maxQueueAllowed && remainingSlots > 0) {
      combined = combined.slice(0, remainingSlots);
      warning = `Excel module limit is ${MAX_EXCEL_MODULES}. Queued ${combined.length} file(s) to match remaining capacity (${remainingSlots} slots left).`;
    }

    setExcelError(warning);
    setExcelFiles(combined);
    if (combined.length === 1) {
      const onlyFile = combined[0];
      const existingSameName = modules.find(
        (m) => m.filename.toLowerCase() === onlyFile.name.toLowerCase()
      );
      const usedCodes = modules
        .filter((m) => m.code !== existingSameName?.code)
        .map((m) => m.code);
      const meta = deriveExcelModuleMeta(onlyFile.name, usedCodes, getSingleDeptCodeHint());
      setExcelCode(existingSameName ? existingSameName.code : meta.code);
      setExcelName(existingSameName ? existingSameName.name : meta.name);
      setExcelWeight(existingSameName ? String(existingSameName.weight || 0) : meta.weight);
      setExcelReplaceExisting(Boolean(existingSameName));
    } else {
      setExcelReplaceExisting(false);
    }
  };

  const uploadLockRef = React.useRef(false);

  const handleUploadExcelModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadLockRef.current || busy) return;
    if (excelFiles.length === 0) {
      setExcelError("Choose at least one valid .xlsx Excel file or folder.");
      return;
    }
    uploadLockRef.current = true;
    setBusy(true);
    setExcelError(null);
    setBanner(null);
    setUploadProgress(null);

    try {
      let totalSheets = 0;
      let totalImported = 0;
      let totalSkipped = 0;
      let totalCleaned = 0;
      const addedCodes: string[] = [];
      const warnings: string[] = [];
      const failedFiles: string[] = [];
      const folderDeptMap = resolveFolderDeptMap(excelFiles);
      const batchMetas = computeBatchMeta(excelFiles, folderDeptMap);

      const bufferedResults = await Promise.allSettled(
        excelFiles.map((file) => snapshotExcelFileAsBlob(file))
      );

      for (let idx = 0; idx < excelFiles.length; idx++) {
        const file = excelFiles[idx];
        const snapResult = bufferedResults[idx];
        if (snapResult.status === "rejected") {
          const reason =
            snapResult.reason instanceof Error
              ? snapResult.reason.message
              : "Invalid or unreadable .xlsx workbook.";
          const errMsg = `${file.name}: ${reason}`;
          if (excelFiles.length === 1) {
            throw new Error(errMsg);
          }
          failedFiles.push(errMsg);
          continue;
        }
        const buffered = snapResult.value;
        const autoMeta = batchMetas[idx];
        const useCustomFields = excelFiles.length === 1;
        const code = (useCustomFields ? excelCode.trim() : autoMeta.code).toUpperCase();
        const name = useCustomFields ? excelName.trim() : autoMeta.name;
        const weight = useCustomFields ? excelWeight || "0" : autoMeta.weight;
        const pct = Math.round(((idx + 1) / excelFiles.length) * 100);

        setUploadProgress(
          `Uploading ${idx + 1} of ${excelFiles.length} (${pct}%): ${file.name}...`
        );

        const inferredFolderDept = folderDeptMap.get(idx);
        const resolvedDeptIds =
          excelScope === "institutional"
            ? []
            : excelDeptId === "__MULTI__"
            ? excelMultiDeptIds
            : excelDeptId && excelDeptId !== "__ALL__"
            ? [excelDeptId]
            : inferredFolderDept
            ? [inferredFolderDept.id]
            : [];

        const isReplace = useCustomFields && excelReplaceExisting;
        const targetUploadCycleId = excelCycleId || activeCycleId || "";
        if (excelImportRows && !targetUploadCycleId) {
          throw new Error("Select a specific target assessment cycle before importing rows.");
        }
        const buildForm = () => {
          const form = new FormData();
          form.set("file", buffered.blob, buffered.name);
          form.set("code", code);
          form.set("name", name);
          form.set("weight", weight);
          form.set("scope", excelScope);
          form.set("importRows", String(excelImportRows));
          form.set("replaceExisting", String(isReplace));
          form.set("syncReplaceRows", String(isReplace && excelImportRows));
          form.set("cycleId", targetUploadCycleId);
          form.set(
            "departmentId",
            excelDeptId === "__MULTI__"
              ? "__ALL__"
              : inferredFolderDept?.id || excelDeptId || "__ALL__"
          );
          form.set("departmentIds", JSON.stringify(resolvedDeptIds));
          return form;
        };

        try {
          const res = await postFormDataWithRetry("/api/portal/modules", buildForm, {
            timeoutMs: 60000,
            maxRetries: 1,
          });
          const parsedRes = await parseUploadJsonResponse(res, "Upload failed");
          if (!parsedRes.ok) {
            const errMsg = `${file.name}: ${parsedRes.errorMessage}`;
            if (excelFiles.length === 1) {
              throw new Error(errMsg);
            }
            failedFiles.push(errMsg);
            continue;
          }
          const json = parsedRes.data;
          if (!json.module?.code) {
            const missingMsg =
              excelFiles.length === 1
                ? `Server returned an incomplete response for ${file.name} (HTTP ${res.status}). Check the dashboard after refresh.`
                : `Incomplete server response (HTTP ${res.status}); verify after refresh`;
            if (excelFiles.length === 1) {
              throw new Error(missingMsg);
            }
            warnings.push(`${file.name}: ${missingMsg}`);
            addedCodes.push(code);
            continue;
          }
          addedCodes.push(json.module.code);
          totalSheets += Array.isArray(json.categories) ? json.categories.length : 0;
          totalImported += Number(json.importedCount || 0);
          totalSkipped += Number(json.skippedDuplicates || 0);
          totalCleaned += Number(json.cleanedDuplicates || 0);
          if (typeof json.importWarning === "string" && json.importWarning) {
            warnings.push(`${file.name}: ${json.importWarning}`);
          }
        } catch (fileErr) {
          const msg = fileErr instanceof Error ? fileErr.message : "Upload failed.";
          if (excelFiles.length === 1) {
            throw fileErr;
          }
          failedFiles.push(`${file.name}: ${msg}`);
        }
      }

      if (addedCodes.length === 0 && failedFiles.length > 0) {
        const previewErr =
          failedFiles.length <= 2
            ? failedFiles.join(" | ")
            : `${failedFiles.slice(0, 2).join(" | ")} (+${failedFiles.length - 2} more)`;
        throw new Error(previewErr);
      }

      setExcelModalOpen(false);
      setExcelFiles([]);
      setExcelCode("");
      setExcelName("");
      setExcelWeight("0");
      setExcelImportRows(true);
      setExcelReplaceExisting(false);
      setUploadProgress(null);
      const previewCodes =
        addedCodes.length > 6
          ? `${addedCodes.slice(0, 6).join(", ")} +${addedCodes.length - 6} more`
          : addedCodes.join(", ");
      const summaryIssues = [...failedFiles, ...warnings];
      const dupNote = [
        totalImported ? `${totalImported} rows imported` : "",
        totalSkipped > 0 ? `${totalSkipped} duplicates skipped` : "",
        totalCleaned > 0 ? `${totalCleaned} old duplicates removed` : "",
      ]
        .filter(Boolean)
        .join(", ");
      setBanner({
        tone: summaryIssues.length > 0 ? "error" : "success",
        text:
          summaryIssues.length > 0
            ? `Added ${addedCodes.length} module(s) (${previewCodes}, ${totalSheets} worksheets${
                dupNote ? `, ${dupNote}` : ""
              }). Notice (${summaryIssues.length}): ${summaryIssues.slice(0, 2).join(" | ")}`
            : `Added ${addedCodes.length} Excel module(s) (${previewCodes}, ${totalSheets} worksheets${
                dupNote ? `, ${dupNote}` : ""
              }). ${
                totalImported && !isSuperAdmin ? "Rows go through approval." : "Now live on all dashboards."
              }`,
      });
      await refreshWorkspace();
    } catch (err) {
      setExcelError(
        err instanceof Error ? err.message : "Excel module upload failed."
      );
    } finally {
      uploadLockRef.current = false;
      setUploadProgress(null);
      setBusy(false);
    }
  };

  const handleRemoveExcelModule = async (mode: "single" | "all" = "single") => {
    if (mode === "single" && !removeModuleCode) return;
    setBusy(true);
    setBanner(null);
    try {
      const payload =
        mode === "all"
          ? { action: "remove-all" }
          : { action: "remove", moduleCode: removeModuleCode };
      const res = await fetch("/api/portal/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to remove Excel module(s).");
      setBanner({
        tone: "success",
        text:
          mode === "all"
            ? `Removed all ${Number(json.removedModules ?? 0) || ""} uploaded Excel module(s) and archived ${Number(json.archivedRecords ?? 0).toLocaleString()} database record(s) across Super Admin, Dean, HODs, and Coordinators. Nothing was deleted. Ready for fresh Excel uploads.`
            : `Removed module ${removeModuleCode} from all dashboards. Its ${Number(json.archivedRecords ?? 0).toLocaleString()} record(s) are archived, not deleted.`,
      });
      setRemoveModuleCode(null);
      setRemoveAllOpen(false);
      await refreshWorkspace();
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Removal failed.",
      });
    } finally {
      setBusy(false);
    }
  };


  /** Generates one module workbook, optionally filtered to a department. Retries once on network/5xx errors. */
  const fetchModuleExport = async (
    moduleCode: string,
    departmentId: string | null
  ): Promise<Blob> => {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const body = new FormData();
        body.set("operation", "export");
        body.set("module", moduleCode);
        if (activeCycleId) body.set("cycle", activeCycleId);
        if (departmentId) body.set("department", departmentId);
        const res = await fetch("/api/portal/workbook", { method: "POST", body });
        if (res.ok) return await res.blob();
        const j = await res.json().catch(() => ({}));
        lastError = new Error(j.error || `Export rejected (HTTP ${res.status}).`);
        if (res.status < 500 && res.status !== 429) break;
        if (res.status === 429) await new Promise((r) => setTimeout(r, 5000));
      } catch (err) {
        lastError = err instanceof Error ? err : new Error("Export failed.");
      }
    }
    throw lastError || new Error("Export failed.");
  };

  const handleExportModule = async (
    moduleCode: string,
    filename: string,
    departmentOverride?: { id: string; code: string } | null
  ) => {
    setBanner(null);
    if (!isAuthorizedForView) {
      setBanner({
        tone: "error",
        text: `Sign in via /${isSuperAdmin ? "super-admin" : "dean"}/login to generate authorized template exports.`,
      });
      return;
    }
    const firstCat = categories.find((c) => c.module === moduleCode);
    if (!firstCat) return;
    setBusy(true);
    try {
      const scopeDept = departmentOverride ?? selectedScopeDept;
      const blob = await fetchModuleExport(moduleCode, scopeDept?.id || null);
      const cleanName = excelDownloadName(filename, moduleCode);
      saveBlobAs(blob, scopeDept ? `${scopeDept.code}_${cleanName}` : cleanName);
      setExportModalOpen(false);
      setBanner({
        tone: "success",
        text: `Generated original-template export (${filename}).`,
      });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Export failed.",
      });
    } finally {
      setBusy(false);
    }
  };


  /** Exports many module workbooks (6 at a time) and saves them as one ZIP. Runs in the browser so no single request hits the server time limit. */
  const BUNDLE_PARALLEL_EXPORTS = 6;
  const handleExportBundle = async (scope: "department" | "all") => {
    setBundleMessage(null);
    if (!isAuthorizedForView) {
      setBundleMessage({ tone: "error", text: "Sign in again to generate exports." });
      return;
    }
    const jobs =
      scope === "department" && exportDept
        ? exportJobsForDepartment(exportDept, false)
        : sortedDepartments.flatMap((d) => exportJobsForDepartment(d, true));
    if (jobs.length === 0) {
      setBundleMessage({ tone: "error", text: "There are no Excel modules to export for this selection." });
      return;
    }

    bundleCancelRef.current = false;
    setBusy(true);
    setBundleProgress({ done: 0, total: jobs.length, current: jobs[0].path });
    const files: Array<{ name: string; data: Uint8Array }> = [];
    const failures: string[] = [];
    let done = 0;
    let next = 0;
    const worker = async () => {
      while (next < jobs.length && !bundleCancelRef.current) {
        const job = jobs[next++];
        setBundleProgress({ done, total: jobs.length, current: job.path });
        try {
          const blob = await fetchModuleExport(job.moduleCode, job.department.id);
          files.push({ name: job.path, data: new Uint8Array(await blob.arrayBuffer()) });
        } catch (err) {
          failures.push(`${job.path}: ${err instanceof Error ? err.message : "Export failed."}`);
        }
        done++;
        setBundleProgress({ done, total: jobs.length, current: job.path });
      }
    };

    try {
      await Promise.all(Array.from({ length: BUNDLE_PARALLEL_EXPORTS }, () => worker()));
      if (bundleCancelRef.current) {
        setBundleMessage({ tone: "error", text: "Download cancelled. No ZIP was saved." });
        return;
      }
      if (files.length === 0) {
        setBundleMessage({
          tone: "error",
          text: `None of the ${jobs.length} files could be generated. ${failures[0] || ""}`,
        });
        return;
      }
      const order = new Map(jobs.map((j, i) => [j.path, i]));
      files.sort((a, b) => (order.get(a.name) ?? 0) - (order.get(b.name) ?? 0));
      if (failures.length > 0) {
        files.push({
          name: "_files_not_generated.txt",
          data: new TextEncoder().encode(failures.join("\r\n") + "\r\n"),
        });
      }
      const cycleLabel = (activeCycleName || "All_Cycles").replace(/[^A-Za-z0-9_-]+/g, "_");
      const zipName =
        scope === "department" && exportDept
          ? `${exportDept.code}_NIRF_Excel_${cycleLabel}.zip`
          : `All_Departments_NIRF_Excel_${cycleLabel}.zip`;
      const zipBytes = buildZip(files);
      saveBlobAs(new Blob([zipBytes as BlobPart], { type: "application/zip" }), zipName);
      const generated = files.length - (failures.length > 0 ? 1 : 0);
      setBundleMessage(
        failures.length > 0
          ? {
              tone: "error",
              text: `Saved ${zipName} with ${generated} of ${jobs.length} files. ${failures.length} could not be generated (listed in _files_not_generated.txt inside the ZIP).`,
            }
          : { tone: "success", text: `Saved ${zipName} with all ${generated} files.` }
      );
    } finally {
      setBundleProgress(null);
      setBusy(false);
    }
  };

  const closeExportModal = () => {
    if (bundleProgress) bundleCancelRef.current = true;
    setExportModalOpen(false);
  };

  const handleSaveAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocateTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/portal/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "allocate",
          moduleCode: allocateTarget.code,
          departmentIds: allocateTarget.departmentIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update department allocation.");
      setBanner({
        tone: "success",
        text: `Updated department visibility for ${allocateTarget.code} (${formatDeptAllocationLabel(allocateTarget.departmentIds)}).`,
      });
      setAllocateTarget(null);
      await refreshWorkspace();
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Allocation update failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      {isExcelManager && (
        <div className="nirf-card border-border-strong p-6 sm:p-8 space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
            <PortalIcon name="xl" />
            <span>{isSuperAdmin ? "Super Admin" : "Dean"} · Reporting &amp; Audit</span>
          </span>
          <h1 className="font-display text-3xl font-semibold text-text-primary">
            Excel &amp; Database Manager
          </h1>
          <p className="text-sm text-text-muted max-w-3xl">
            Every uploaded Excel, grouped by department, with its sheets, records and Updated / Not Updated
            status.{" "}
            {isSuperAdmin
              ? "Add, update, assign departments or remove Excel files here."
              : "Remove Excel files here; uploads and updates are done by the Super Admin."}{" "}
            Every removal asks for confirmation and is written to the Audit Log.
          </p>
          {canMutate && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setExcelError(null);
                  setExcelModalOpen(true);
                }}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                <PortalIcon name="xl" />
                <span>Add Excel File</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Page Header */}
      {!isExcelManager && (
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
        <div className="space-y-2 min-w-0 flex-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
              <PortalIcon name={isSuperAdmin ? "shield" : "cap"} />
              <span>
                {isSuperAdmin
                  ? "Super Admin Institutional Portal"
                  : "Dean Institutional Monitoring Portal"}
              </span>
            </span>
            <span className="text-xs font-semibold text-accent-text">
              {selectedScopeDept
                ? `· Filtered to ${selectedScopeDept.code} (${selectedScopeDept.name})`
                : isSuperAdmin
                ? "· Full Institutional Administration"
                : "· Unified All-Departments View, Edit & Upload"}
            </span>
            {selectedScopeDept && (
              <button
                type="button"
                onClick={() => setActiveDepartmentId("")}
                className="text-xs font-bold px-2.5 py-0.5 rounded-full border border-border bg-panel-2 text-text-primary hover:border-border-strong"
              >
                Show All Departments ✕
              </button>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            {isSuperAdmin
              ? "Institutional NIRF Governance & Analytics"
              : "Dean Academic Quality & All-Departments Portal"}
          </h1>
          <p className="text-sm text-text-muted">
            {selectedScopeDept
              ? `Showing only Excel modules, analytics, staff, and records assigned to ${selectedScopeDept.code} — ${selectedScopeDept.name} (${modules.length} module(s), ${categories.length} worksheets).`
              : isSuperAdmin
              ? `Centralized oversight across ${modules.length} uploaded Excel module(s), ${categories.length} worksheets, accounts, and template exports.`
              : `One institutional Dean portal connected to all ${departments.length} departments across ${modules.length} Excel module(s) with full view, edit, upload, and export access.`}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 shrink-0 [&>button]:w-full [&>button]:whitespace-nowrap">
          <DashboardManualButton manualKey={isSuperAdmin ? "super_admin" : "dean"} />

          {modules.length > 0 && (
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="nirf-btn nirf-btn-secondary text-xs"
            >
              <PortalIcon name="dl" />
              <span>Export Official XLSX</span>
            </button>
          )}

          {isAuthorizedForView && modules.length > 0 && <ConsolidatedExportButton />}

          {canMutate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setExcelError(null);
                  setExcelModalOpen(true);
                }}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                <PortalIcon name="xl" />
                <span>Add Excel File</span>
              </button>
              <button
                type="button"
                onClick={() => setDeptModalOpen(true)}
                className="nirf-btn nirf-btn-secondary text-xs"
              >
                <PortalIcon name="inst" />
                <span>Add Department</span>
              </button>
              <button
                type="button"
                onClick={() => setManageDeptsOpen(true)}
                className="nirf-btn nirf-btn-secondary text-xs"
              >
                <PortalIcon name="grid" />
                <span>All Departments ({departments.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setInviteModalOpen(true)}
                className="nirf-btn nirf-btn-secondary text-xs"
              >
                <PortalIcon name="users" />
                <span>Invite Team Member</span>
              </button>
            </>
          )}
        </div>
      </div>
      )}

      {/* Auth / Unconfigured Notice */}
      {!isAuthorizedForView && (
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
                  ? `Sign in required for ${isSuperAdmin ? "Super Admin" : "Dean"} institutional data`
                  : "Supabase Backend Environment Not Configured"}
              </p>
              <p className="mt-0.5 text-text-primary">
                No demo counts or placeholder metrics are shown. Sign in through{" "}
                <Link
                  href={isSuperAdmin ? "/super-admin/login" : "/dean/login"}
                  className="font-bold text-accent-text underline underline-offset-4"
                >
                  /{isSuperAdmin ? "super-admin" : "dean"}/login
                </Link>{" "}
                to view authorized records.
              </p>
            </div>
          </div>
          <Link
            href={isSuperAdmin ? "/super-admin/login" : "/dean/login"}
            className="nirf-btn nirf-btn-primary text-xs shrink-0"
          >
            <span>Portal Sign In</span>
            <PortalIcon name="arrow" />
          </Link>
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

      {/* KPI Strip (Playfair big numbers, zero fabricated data) */}
      {!isExcelManager && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="nirf-card border-border-strong bg-panel-2 p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-accent-text">
              {selectedScopeDept
                ? `${selectedScopeDept.code} Department Records`
                : "Institutional Records"}
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="db" />
            </span>
          </div>
          <div className="my-3 font-display text-4xl font-bold text-accent-display tabular-nums">
            {isLoadingData && isAuthorizedForView ? (
              <NirfSkeleton className="h-9 w-24" />
            ) : isAuthorizedForView ? (
              totalCommittedRecords.toLocaleString()
            ) : (
              "—"
            )}
          </div>
          <p className="text-xs text-text-muted">
            {isAuthorizedForView
              ? totalCommittedRecords === 0
                ? "Empty database — import or add records"
                : "Verified records across active scope"
              : "Sign in to load database metrics"}
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-text-muted">
              Categories Covered
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="grid" />
            </span>
          </div>
          <div className="my-3 font-display text-4xl font-bold text-text-primary tabular-nums">
            {isAuthorizedForView
              ? `${coveredCategoriesCount}/${totalInputCategoriesCount}`
              : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Out of {totalInputCategoriesCount} input worksheet(s) · {modules.length} / {MAX_EXCEL_MODULES} Excel modules
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-text-muted">
              Departments &amp; Cycles
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="inst" />
            </span>
          </div>
          <div className="my-3 font-display text-4xl font-bold text-text-primary tabular-nums">
            {isAuthorizedForView
              ? `${departments.length} · ${cycles.length}`
              : "—"}
          </div>
          <div className="flex items-center justify-between text-xs text-text-muted">
            <span>Departments / Cycles</span>
            {canMutate && (
              <button
                type="button"
                onClick={() => setCycleModalOpen(true)}
                className="font-bold text-accent-text hover:underline inline-flex items-center gap-1"
              >
                <PortalIcon name="cal" />
                <span>+ Cycle</span>
              </button>
            )}
          </div>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-text-muted">
              Calculated Formulas &amp; NIRF Score
            </span>
            <span className="text-semantic-warning text-lg">
              <PortalIcon name="trophy" />
            </span>
          </div>
          {(() => {
            const calcTotal = evalReports.reduce((s, r) => s + r.calculatedCount, 0);
            const totalFormulaCount = evalReports.reduce(
              (s, r) => s + r.formulaResults.length,
              0
            );
            return (
              <>
                <div className="my-3 font-display text-2xl font-bold text-text-primary tabular-nums">
                  {scoreStatus.isCalculable && scoreStatus.overallScore !== null
                    ? scoreStatus.overallScore
                    : calcTotal > 0
                    ? `${calcTotal} Calculated`
                    : "Unavailable"}
                </div>
                <p className="text-xs text-text-muted">
                  {calcTotal > 0
                    ? `${calcTotal}/${totalFormulaCount} Excel formulas live; official NIRF PR survey marks pending`
                    : scoreStatus.notice || "Requires verified inputs & formulas"}
                </p>
              </>
            );
          })()}
        </div>
      </div>
      )}

      {/* Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {!isExcelManager && (
        <div className="lg:col-span-12 nirf-card p-6 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                {showDeptProgress
                  ? "Department Update Progress (All Departments)"
                  : `Records by NIRF Module (Actual Scope${selectedScopeDept ? ` · ${selectedScopeDept.code}` : ""})`}
              </h2>
              <p className="text-xs text-text-muted">
                {showDeptProgress
                  ? "Share of each department's Excel worksheets that have saved records. Select a department to see it module-wise."
                  : "Counts of committed database rows per module — never fabricated scores"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowChartTable(!showChartTable)}
              className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs self-start"
            >
              <PortalIcon name={showChartTable ? "chart" : "grid"} />
              <span>{showChartTable ? "Graph + Analysis" : "Table Only"}</span>
            </button>
          </div>

          {!isAuthorizedForView ? (
            <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted space-y-2">
              <span className="text-2xl text-accent-display inline-flex">
                <PortalIcon name="chart" />
              </span>
              <p>
                Sign in as {isSuperAdmin ? "Super Admin" : "Dean"} to visualize real database coverage.
              </p>
            </div>
          ) : totalCommittedRecords === 0 || moduleStats.length === 0 ? (
            <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted space-y-2">
              <span className="text-2xl text-accent-display inline-flex">
                <PortalIcon name="chart" />
              </span>
              <p>
                {selectedScopeDept && moduleStats.length === 0
                  ? `No Excel modules are assigned to ${selectedScopeDept.code} (${selectedScopeDept.name}) yet.`
                  : "No records have been imported or added yet. Open any NIRF module to import XLSX data or add records."}
              </p>
            </div>
          ) : showDeptProgress ? (
            <div className="space-y-4">
              {!showChartTable && (
                <>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
                    {(
                      [
                        ["complete", "100% updated"],
                        ["partial", "50–99%"],
                        ["low", "Below 50%"],
                      ] as const
                    ).map(([band, label]) => (
                      <span key={band} className="inline-flex items-center gap-1.5">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-sm"
                          style={{ backgroundColor: PROGRESS_COLORS[band] }}
                        />
                        {label}
                      </span>
                    ))}
                    <span>· Click a bar to open that department</span>
                  </div>
                  <div className="h-72 w-full">
                    <LazyBarChart
                      data={departmentProgress as unknown as Array<Record<string, unknown>>}
                      xKey="code"
                      labelKey="name"
                      yKey="percent"
                      seriesName="Updated"
                      valueSuffix="%"
                      yDomain={[0, 100]}
                      colorKey="color"
                      detailKey="detail"
                      onBarClick={(row) => setActiveDepartmentId(String(row.departmentId || ""))}
                      tokens={chartTokens}
                    />
                  </div>
                </>
              )}
              <div
                className={`table-scroll ${showChartTable ? "max-h-[520px]" : "max-h-60"} overflow-y-auto rounded-[var(--r-md)] border border-border`}
              >
                <table className="nirf-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th className="text-right">Modules fully updated</th>
                      <th className="text-right">Sheets updated</th>
                      <th className="text-right">Updated</th>
                      <th className="text-right">Records</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departmentProgress.map((d) => (
                      <tr
                        key={d.departmentId}
                        className="cursor-pointer"
                        onClick={() => setActiveDepartmentId(d.departmentId)}
                        title={`Show ${d.code} module-wise`}
                      >
                        <td>
                          <span className="font-mono font-bold text-accent-text">{d.code}</span>
                          <span className="ml-2 text-text-primary">{d.name}</span>
                        </td>
                        <td className="tabular-nums text-right">
                          {d.modulesUpdated}/{d.modulesTotal}
                        </td>
                        <td className="tabular-nums text-right text-text-muted">
                          {d.sheetsUpdated}/{d.sheetsTotal}
                        </td>
                        <td className="tabular-nums text-right font-bold" style={{ color: d.color }}>
                          {d.percent}%
                        </td>
                        <td className="tabular-nums text-right">{d.records.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : showChartTable ? (
            <div className="table-scroll max-h-[520px] overflow-y-auto rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Analysis / Workbook Name</th>
                    <th>Records</th>
                    <th>Populated Input Sheets</th>
                  </tr>
                </thead>
                <tbody>
                  {moduleStats.map((m) => (
                    <tr key={m.code}>
                      <td className="font-mono font-bold text-accent-text whitespace-nowrap">
                        {m.code}
                      </td>
                      <td className="font-semibold">{m.name}</td>
                      <td className="tabular-nums font-bold">{m.records.toLocaleString()}</td>
                      <td className="tabular-nums">
                        {m.populatedCategories} / {m.inputCategories}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-4">
              {moduleStats.length > 20 && (
                <p className="text-xs text-text-muted">
                  Showing top 20 active modules in bar chart (switch to Table Only for all {moduleStats.length} modules).
                </p>
              )}
              <div className="h-72 w-full">
                <LazyBarChart
                  data={
                    moduleStats.length > 20
                      ? [...moduleStats].sort((a, b) => b.records - a.records).slice(0, 20)
                      : moduleStats
                  }
                  xKey="code"
                  labelKey="name"
                  yKey="records"
                  seriesName="Committed Records"
                  tokens={chartTokens}
                />
              </div>

              {/* Complete Analysis Names & Counts Summary directly beneath graph */}
              <div className="table-scroll max-h-60 overflow-y-auto rounded-[var(--r-md)] border border-border">
                <table className="nirf-table">
                  <thead>
                    <tr>
                      <th>Module</th>
                      <th>Analysis / Workbook Name</th>
                      <th className="text-right">Records</th>
                      <th className="text-right">Sheets</th>
                    </tr>
                  </thead>
                  <tbody>
                    {moduleStats.map((m) => (
                      <tr key={m.code}>
                        <td className="font-mono font-bold text-accent-text whitespace-nowrap">
                          {m.code}
                        </td>
                        <td className="font-semibold text-text-primary">{m.name}</td>
                        <td className="tabular-nums text-right font-bold">
                          {m.records.toLocaleString()}
                        </td>
                        <td className="tabular-nums text-right text-text-muted">
                          {m.populatedCategories}/{m.inputCategories}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Uploaded Excel list: lives on the Excel & Database Manager page (left menu). */}
        {isExcelManager && (
        <div className="lg:col-span-12 nirf-card p-6 space-y-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <h2 className="font-display text-lg font-semibold text-text-primary">
                {selectedScopeDept
                  ? `${selectedScopeDept.code} Assigned Excel Dashboards (${moduleStats.length})`
                  : `Uploaded Excel Dashboards (${moduleStats.length} / ${MAX_EXCEL_MODULES})`}
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                {canDeleteExcel && (
                  <button
                    type="button"
                    onClick={() => setRemovedModulesOpen(true)}
                    className="text-xs font-bold text-accent-text hover:underline"
                  >
                    Removed Modules
                  </button>
                )}
                {canDeleteExcel && (modules.length > 0 || totalCommittedRecords > 0) && (
                  <button
                    type="button"
                    onClick={() => setRemoveAllOpen(true)}
                    className="text-xs font-bold text-semantic-error hover:underline"
                  >
                    Archive All (Excel + DB)
                  </button>
                )}
                <Link
                  href="/analytics"
                  className="text-xs font-bold text-accent-text hover:underline inline-flex items-center gap-1"
                >
                  <span>Analytics Center</span>
                  <PortalIcon name="arrow" />
                </Link>
              </div>
            </div>
            <UpdateStatusLegend cycleName={activeCycleName} />
          </div>

          {moduleStats.length > 5 && (
            <input
              type="search"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              placeholder={`Filter ${moduleStats.length} uploaded Excel modules...`}
              aria-label="Filter uploaded Excel modules"
              className="nirf-input min-h-[36px] text-xs"
            />
          )}

          {moduleStats.length === 0 ? (
            <div className="p-6 rounded-[var(--r-md)] border border-border bg-bg-2 text-center space-y-3">
              <p className="text-xs text-text-muted">
                {selectedScopeDept
                  ? `No Excel modules allocated to ${selectedScopeDept.code} (${selectedScopeDept.name}). Switch to All Departments or use Depts on a module to allocate it.`
                  : `No Excel modules added yet. ${canMutate ? "Upload an .xlsx workbook to create its module dashboard across all roles." : "Ask Super Admin to upload an Excel workbook."}`}
              </p>
              {canMutate && (
                <button
                  type="button"
                  onClick={() => {
                    setExcelError(null);
                    setExcelModalOpen(true);
                  }}
                  className="nirf-btn nirf-btn-primary text-xs"
                >
                  <PortalIcon name="xl" />
                  <span>Add First Excel File</span>
                </button>
              )}
            </div>
          ) : filteredModuleStats.length === 0 ? (
            <div className="p-6 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
              No uploaded Excel modules match your search filter.
            </div>
          ) : (
            <div className="space-y-4">
              {moduleDeptGroups.map((group) => (
                <div key={group.key} className="space-y-2.5">
                  <div className="sticky top-0 z-10 flex items-center justify-between gap-2 rounded-[var(--r-sm)] border border-border bg-panel px-3 py-1.5 text-xs font-bold text-accent-text">
                    <span className="truncate" title={group.label}>
                      {group.label}
                    </span>
                    <span className="shrink-0 tabular-nums text-text-muted">
                      {group.modules.length} module{group.modules.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {group.modules.map((m) => (
                      <div
                        key={`${group.key}::${m.code}`}
                        className={`p-3.5 rounded-[var(--r-sm)] border hover:border-border-strong transition-all space-y-2 ${
                          isAuthorizedForView
                            ? updateSurfaceClass(m.updateStatus.state)
                            : "border-border bg-panel-2"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => toggleModuleOpen(m.code)}
                            aria-expanded={openModuleCodes.has(m.code)}
                            title={openModuleCodes.has(m.code) ? "Hide sheets" : "Show the sheets inside this Excel"}
                            className="flex flex-1 basis-48 items-center gap-2 min-w-0 text-left hover:underline"
                          >
                            <span
                              aria-hidden="true"
                              className={`shrink-0 text-text-muted transition-transform ${
                                openModuleCodes.has(m.code) ? "rotate-90" : ""
                              }`}
                            >
                              ▸
                            </span>
                            <span className="font-mono font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg shrink-0">
                              {m.code}
                            </span>
                            <span className="font-bold text-text-primary truncate">
                              {m.cleanName}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleModuleOpen(m.code)}
                            aria-expanded={openModuleCodes.has(m.code)}
                            className={`shrink-0 px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors ${
                              openModuleCodes.has(m.code)
                                ? "bg-accent text-accent-ink border-accent"
                                : "bg-panel border-accent text-accent-text hover:bg-row-hover"
                            }`}
                          >
                            {openModuleCodes.has(m.code)
                              ? "Hide sheets ▴"
                              : `Show sheets (${categories.filter((c) => c.module === m.code).length}) ▾`}
                          </button>
                          <div className="flex flex-wrap items-center gap-2 ml-auto">
                            {isAuthorizedForView && (
                              <UpdateStatusBadge
                                status={m.updateStatus}
                                showCounts
                                noun="sheets"
                              />
                            )}
                            <span className="font-semibold text-text-muted tabular-nums">
                              {m.weight > 0 ? `${m.weight}% wt` : `${m.totalCategories} sheets`}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs text-text-muted tabular-nums">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-bg-2 border border-border text-[11px] font-semibold text-accent-text truncate max-w-[180px]">
                              {formatDeptAllocationLabel(m.departmentIds)}
                            </span>
                            <span className="truncate max-w-[120px]">{m.filename}</span>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <Link
                              href={`/workbooks/${encodeURIComponent(m.code)}`}
                              className="font-bold text-accent-text hover:underline"
                            >
                              {isAuthorizedForView ? `${m.records} rec →` : "Open →"}
                            </Link>
                            {canMutate && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setUpdateTemplateTarget({
                                      code: m.code,
                                      name: m.rawName,
                                      filename: m.filename,
                                      weight: m.weight,
                                      departmentIds: m.departmentIds,
                                    })
                                  }
                                  className="font-bold text-accent-text hover:underline"
                                >
                                  Update
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAllocateTarget({
                                      code: m.code,
                                      name: m.rawName,
                                      departmentIds: m.departmentIds,
                                    })
                                  }
                                  className="font-bold text-text-primary hover:text-accent-text hover:underline"
                                >
                                  Depts
                                </button>
                              </>
                            )}
                            {canDeleteExcel && (
                              <button
                                type="button"
                                onClick={() => setRemoveModuleCode(m.code)}
                                className="font-bold text-semantic-error hover:underline"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                        {openModuleCodes.has(m.code) && (
                          <div className="pt-2 border-t border-border space-y-1">
                            <p className="text-[11px] font-bold text-text-secondary">
                              Sheets inside {m.code} — choose one to open only that sheet
                            </p>
                            {categories.filter((c) => c.module === m.code).length === 0 ? (
                              <p className="text-[11px] text-text-muted">No sheets found in this Excel.</p>
                            ) : (
                              categories
                                .filter((c) => c.module === m.code)
                                .map((c) => {
                                  const writable = isWritableWorksheetCategory(c);
                                  const st = getCategoryUpdateStatus(c, countsByCategory);
                                  return (
                                    <Link
                                      key={c.id}
                                      href={`/workbooks/${encodeURIComponent(m.code)}?category=${encodeURIComponent(c.id)}&only=1`}
                                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--r-sm)] border border-border bg-panel hover:border-accent text-xs transition-colors"
                                    >
                                      <span className="font-semibold text-text-primary truncate">{c.name}</span>
                                      {writable && isAuthorizedForView ? (
                                        <span
                                          className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap shrink-0 tabular-nums ${updatePillClass(
                                            st.state
                                          )}`}
                                        >
                                          {updateStatusText(st)}
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded border border-border bg-bg-2 text-[10px] font-bold text-text-muted shrink-0">
                                          {writable ? "Open" : "Guide"}
                                        </span>
                                      )}
                                    </Link>
                                  );
                                })
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        )}
      </div>

      {/* Home-only sections */}
      {!isExcelManager && (
      <>
      {/* Live Formula & Column Calculation Summary */}
      {isAuthorizedForView && (
        <LiveFormulaPanel
          reports={evalReports}
          loading={evalLoading}
          compact
          title={`Live Formula & Aggregate Calculations${selectedScopeDept ? ` (${selectedScopeDept.code})` : ""}`}
        />
      )}

      {/* Upload & Approval Pipeline Controls (Super Admin toggles / Dean approval queue) */}
      {isAuthorizedForView &&
        (isSuperAdmin ? (
          <>
            <SuperAdminPipelinePanel />
            <ApprovalQueuePanel reviewerRole="super_admin" />
          </>
        ) : (
          <ApprovalQueuePanel reviewerRole="dean" />
        ))}

      {/* Institutional Queries Tracker (Super Admin & Dean) */}
      {isAuthorizedForView && (
        <QueriesTrackerPanel
          mode="reviewer"
          title={`Coordinator Queries & Corrections${selectedScopeDept ? ` (${selectedScopeDept.code})` : ""}`}
          subtitle="Mistake queries raised by Super Admin, Dean, or HOD — track Coordinator fixes and verify them directly in the sheet."
        />
      )}

      {/* Super Admin & Dean Team Directory */}
      {canMutate && (
        <div className="nirf-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-semibold text-text-primary">
                {selectedScopeDept
                  ? `${selectedScopeDept.code} Assigned Memberships (${scopedDirectoryMembers.length})`
                  : `Institutional Memberships (${scopedDirectoryMembers.length})`}
              </h2>
              <p className="text-xs text-text-muted">
                {selectedScopeDept
                  ? `HODs and Coordinators provisioned for ${selectedScopeDept.code} — ${selectedScopeDept.name}`
                  : "Active Deans, HODs, and Coordinators provisioned via Supabase Auth"}
              </p>
              <UpdateStatusLegend cycleName={activeCycleName} />
            </div>
          </div>

          {scopedDirectoryMembers.length === 0 ? (
            <p className="text-xs text-text-muted py-4">
              {selectedScopeDept
                ? `No HODs or Coordinators assigned to ${selectedScopeDept.code} yet.`
                : "No memberships returned yet."}
            </p>
          ) : (
            <div className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Full Name</th>
                    <th>Role</th>
                    <th>Department</th>
                    <th>Update Status</th>
                    <th>Account</th>
                    <th className="text-right">Access</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedDirectoryMembers.map((m) => {
                    const deptCountMap = m.department_id
                      ? countsByDeptMap.get(m.department_id) || emptyCountMap
                      : countsByCategory;
                    const memberUpdateStatus =
                      m.role === "coordinator" || m.role === "faculty"
                        ? getCoordinatorUpdateStatus(
                            assignments
                              .filter((a) => a.user_id === m.user_id)
                              .map((a) => a.category_id),
                            categoryMap,
                            deptCountMap
                          )
                        : m.role === "department_admin" && m.department_id
                        ? getDepartmentUpdateStatus(
                            m.department_id,
                            modules,
                            categories,
                            deptCountMap
                          )
                        : null;
                    return (
                    <tr key={m.user_id}>
                      <td className="font-bold text-text-primary">
                        {m.full_name}
                      </td>
                      <td>{roleNames[m.role]}</td>
                      <td className="font-mono">
                        {departments.find((d) => d.id === m.department_id)
                          ?.code || "Institutional"}
                      </td>
                      <td>
                        {memberUpdateStatus ? (
                          <UpdateStatusBadge
                            status={memberUpdateStatus}
                            showCounts
                            noun="sheets"
                            unassignedLabel={
                              m.role === "coordinator" || m.role === "faculty"
                                ? "Not Updated"
                                : undefined
                            }
                          />
                        ) : (
                          <span className="text-xs font-semibold text-text-muted">
                            Institutional
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                            m.is_active
                              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                          }`}
                        >
                          <PortalIcon name={m.is_active ? "check" : "lock"} />
                          <span>{m.is_active ? "Active" : "Disabled"}</span>
                        </span>
                      </td>
                      <td className="text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {["dean", "department_admin", "coordinator", "faculty"].includes(m.role) && (
                            <button
                              type="button"
                              onClick={() => {
                                setResetError(null);
                                setResetResult(null);
                                setResetPassword("");
                                setResetTarget({
                                  user_id: m.user_id,
                                  full_name: m.full_name,
                                  role: m.role,
                                });
                              }}
                              className="nirf-btn nirf-btn-ghost min-h-[36px] px-2.5 text-xs text-accent-text"
                            >
                              Reset Password / Link
                            </button>
                          )}
                          {m.user_id !== member?.user_id &&
                            ["dean", "department_admin", "coordinator", "faculty"].includes(m.role) && (
                            <button
                              type="button"
                              disabled={toggleMemberBusyId === m.user_id}
                              onClick={() =>
                                void handleToggleMemberActive(
                                  m.user_id,
                                  m.full_name,
                                  m.is_active
                                )
                              }
                              className={`nirf-btn nirf-btn-ghost min-h-[36px] px-2.5 text-xs ${
                                m.is_active ? "text-semantic-warning" : "text-semantic-info"
                              } disabled:opacity-50`}
                            >
                              {toggleMemberBusyId === m.user_id
                                ? m.is_active
                                  ? "Disabling..."
                                  : "Enabling..."
                                : m.is_active
                                ? "Disable"
                                : "Enable"}
                            </button>
                          )}
                          {m.user_id !== member?.user_id ? (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteMemberTarget({
                                  user_id: m.user_id,
                                  full_name: m.full_name,
                                  role: m.role,
                                })
                              }
                              className="nirf-btn nirf-btn-ghost min-h-[36px] px-2.5 text-xs text-semantic-error"
                            >
                              Delete
                            </button>
                          ) : (
                            <span className="text-xs font-semibold text-text-muted px-2">
                              Active You
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Super Admin & Dean All Departments Directory */}
      {canMutate && (
        <div id="departments-directory" className="nirf-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                {selectedScopeDept
                  ? `${selectedScopeDept.code} Department Details`
                  : `Institutional Departments (${scopedDirectoryDepts.length})`}
              </h2>
              <p className="text-xs text-text-muted">
                {selectedScopeDept
                  ? `Showing details for ${selectedScopeDept.code} — ${selectedScopeDept.name}`
                  : "View, edit, or archive all institutional departments (both existing and newly created)"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start">
              {!selectedScopeDept && departments.length > 5 && (
                <input
                  type="search"
                  value={deptSearch}
                  onChange={(e) => setDeptSearch(e.target.value)}
                  placeholder="Filter departments..."
                  aria-label="Filter departments"
                  className="nirf-input min-h-[38px] text-xs sm:w-52"
                />
              )}
              <button
                type="button"
                onClick={() => setDeptModalOpen(true)}
                className="nirf-btn nirf-btn-primary min-h-[38px] px-3.5 text-xs"
              >
                <PortalIcon name="inst" />
                <span>Add Department</span>
              </button>
            </div>
          </div>

          {scopedDirectoryDepts.length === 0 ? (
            <p className="text-xs text-text-muted py-4">
              No departments configured yet. Click Add Department to create one.
            </p>
          ) : (
            <div className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Department Name</th>
                    <th>Update Status</th>
                    <th className="text-right">Staff Accounts</th>
                    <th className="text-right">Records</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedDirectoryDepts
                    .filter((d) => {
                      const q = deptSearch.trim().toLowerCase();
                      return !q || `${d.code} ${d.name}`.toLowerCase().includes(q);
                    })
                    .map((d) => {
                      const staffCount = visibleDirectoryMembers.filter(
                        (m) => m.department_id === d.id
                      ).length;
                      const recCount = overview
                        .filter((o) => o.department_id === d.id)
                        .reduce((s, o) => s + Number(o.records || 0), 0);
                      const deptStatus = getDepartmentUpdateStatus(
                        d.id,
                        modules,
                        categories,
                        countsByDeptMap.get(d.id) || emptyCountMap
                      );
                      return (
                        <tr key={d.id}>
                          <td className="font-mono font-bold text-accent-text whitespace-nowrap">
                            {d.code}
                          </td>
                          <td className="font-semibold text-text-primary">
                            {d.name}
                          </td>
                          <td>
                            <UpdateStatusBadge
                              status={deptStatus}
                              showCounts
                              noun="sheets"
                            />
                          </td>
                          <td className="text-right tabular-nums text-text-muted">
                            {staffCount}
                          </td>
                          <td className="text-right tabular-nums font-semibold">
                            {recCount.toLocaleString()}
                          </td>
                          <td className="text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditDeptTarget({
                                    id: d.id,
                                    code: d.code,
                                    name: d.name,
                                  })
                                }
                                className="nirf-btn nirf-btn-ghost min-h-[36px] px-2.5 text-xs text-accent-text"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteDeptForce(false);
                                  setDeleteDeptError(null);
                                  setDeleteDeptTarget({
                                    id: d.id,
                                    code: d.code,
                                    name: d.name,
                                  });
                                }}
                                className="nirf-btn nirf-btn-ghost min-h-[36px] px-2.5 text-xs text-semantic-error"
                              >
                                Archive
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Recent Server Activity Table */}
      <div className="nirf-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Recent Institutional Audit Events
            </h2>
            <p className="text-xs text-text-muted">
              Server-generated append-only trail of imports, record mutations, and exports
            </p>
          </div>
          <Link
            href="/audit-logs"
            className="text-xs font-bold text-accent-text hover:underline"
          >
            Full Audit Trail →
          </Link>
        </div>

        {scopedAuditLogs.length === 0 ? (
          <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
            {isAuthorizedForView
              ? "No audit events recorded for the selected filters yet."
              : "Sign in to view institutional activity logs."}
          </div>
        ) : (
          <div className="table-scroll rounded-[var(--r-md)] border border-border">
            <table className="nirf-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Role</th>
                  <th>Category</th>
                </tr>
              </thead>
              <tbody>
                {scopedAuditLogs.slice(0, 8).map((log) => (
                  <tr key={log.id}>
                    <td className="font-mono text-text-muted">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="font-bold text-accent-text">
                      {log.action}
                    </td>
                    <td>{log.actor_role}</td>
                    <td>
                      {categoryById(log.category_id || "")?.name || "Platform"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </>
      )}

      {/* EXPORT MODAL */}
      <NirfModal
        open={exportModalOpen}
        onClose={closeExportModal}
        title="Original-Template Excel Export"
        subtitle="Generates original-format .xlsx files preserving immutable masters"
      >
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-[var(--r-sm)] border border-border bg-panel-2 space-y-2.5">
            <label htmlFor="export-dept" className="block font-bold text-text-primary">
              Department
            </label>
            <select
              id="export-dept"
              value={exportDeptId}
              disabled={Boolean(bundleProgress)}
              onChange={(e) => {
                setExportDeptId(e.target.value);
                setBundleMessage(null);
              }}
              className="nirf-input min-h-[38px] w-full"
            >
              <option value="">All departments (grouped)</option>
              {sortedDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              {exportDept && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleExportBundle("department")}
                  className="nirf-btn nirf-btn-primary min-h-[38px] px-3 text-xs"
                >
                  Download all for {exportDept.code} (.zip, {exportGroups[0]?.modules.length || 0} files)
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExportBundle("all")}
                className={`nirf-btn ${exportDept ? "nirf-btn-secondary" : "nirf-btn-primary"} min-h-[38px] px-3 text-xs`}
              >
                Download all departments (.zip, {allDepartmentsJobCount} files)
              </button>
            </div>
            {!exportDept && (
              <p className="text-text-muted">
                The all-departments ZIP has one folder per department, each with that
                department&apos;s files and data. Large downloads take a few minutes.
              </p>
            )}
            {bundleProgress && (
              <div role="status" aria-live="polite" className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 font-semibold text-text-primary">
                  <span>
                    Preparing {Math.min(bundleProgress.done + 1, bundleProgress.total)} of{" "}
                    {bundleProgress.total}…
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      bundleCancelRef.current = true;
                    }}
                    className="nirf-btn nirf-btn-ghost min-h-[30px] px-2 text-xs"
                  >
                    Cancel
                  </button>
                </div>
                <div className="h-1.5 w-full rounded-full bg-border overflow-hidden">
                  <div
                    className="h-full bg-accent transition-all"
                    style={{
                      width: `${Math.round((bundleProgress.done / bundleProgress.total) * 100)}%`,
                    }}
                  />
                </div>
                <p className="text-text-muted font-mono truncate">{bundleProgress.current}</p>
              </div>
            )}
            {bundleMessage && (
              <div
                role={bundleMessage.tone === "error" ? "alert" : "status"}
                className={`p-2.5 rounded-[var(--r-sm)] border font-semibold ${
                  bundleMessage.tone === "error"
                    ? "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                    : "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                }`}
              >
                {bundleMessage.text}
              </div>
            )}
          </div>

          {exportGroups.every((g) => g.modules.length === 0) && (
            <p className="text-text-muted">No Excel modules are available for this department.</p>
          )}

          {exportGroups
            .filter((g) => g.modules.length > 0)
            .map((group) => (
              <section key={group.key} className="space-y-2">
                <h3 className="pt-1 text-[11px] font-bold uppercase tracking-wide text-text-muted">
                  {group.label} · {group.modules.length}
                </h3>
                {group.modules.map((m) => (
                  <div
                    key={`${group.key}:${m.code}`}
                    className="p-3.5 rounded-[var(--r-sm)] border border-border bg-panel-2 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-text-primary">
                        {m.code} — {m.name}
                      </p>
                      <p className="text-xs text-text-muted font-mono truncate">{m.filename}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleExportModule(
                          m.code,
                          m.filename,
                          exportDept ? { id: exportDept.id, code: exportDept.code } : undefined
                        )
                      }
                      className="nirf-btn nirf-btn-primary min-h-[38px] px-3 text-xs shrink-0"
                    >
                      Download
                    </button>
                  </div>
                ))}
              </section>
            ))}
        </div>
      </NirfModal>

      {/* ADD DEPARTMENT MODAL */}
      <NirfModal
        open={deptModalOpen}
        onClose={() => {
          setDeptModalOpen(false);
          setDeptError(null);
        }}
        title="Create Institutional Department"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateDepartment} className="space-y-4 text-xs">
          {deptError && (
            <div
              role="alert"
              className="p-3 rounded-[var(--r-sm)] bg-semantic-error-bg border border-semantic-error-border text-semantic-error font-semibold"
            >
              {deptError}
            </div>
          )}
          <div>
            <label className="block font-bold mb-1.5 text-text-primary">
              Department Code
            </label>
            <input
              required
              maxLength={32}
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              placeholder="e.g. CSE or AI & DS"
              className="nirf-input uppercase"
            />
          </div>
          <div>
            <label className="block font-bold mb-1.5 text-text-primary">
              Department Name
            </label>
            <input
              required
              maxLength={160}
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="Computer Science and Engineering"
              className="nirf-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => {
                setDeptModalOpen(false);
                setDeptError(null);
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
              {busy ? "Saving..." : "Save Department"}
            </button>
          </div>
        </form>
      </NirfModal>

      {/* CREATE CYCLE MODAL */}
      <NirfModal
        open={cycleModalOpen}
        onClose={() => setCycleModalOpen(false)}
        title="Create Assessment Cycle"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateCycle} className="space-y-4 text-xs">
          <div>
            <label className="block font-bold mb-1.5 text-text-primary">
              Cycle Name
            </label>
            <input
              required
              value={cycleName}
              onChange={(e) => setCycleName(e.target.value)}
              placeholder="e.g. NIRF 2026 Engineering Cycle"
              className="nirf-input"
            />
          </div>
          <div>
            <label className="block font-bold mb-1.5 text-text-primary">
              Reporting Year
            </label>
            <input
              type="number"
              required
              min={2000}
              max={2200}
              value={cycleYear}
              onChange={(e) => setCycleYear(e.target.value)}
              className="nirf-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => setCycleModalOpen(false)}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              Save Cycle
            </button>
          </div>
        </form>
      </NirfModal>

      {/* INVITE USER MODAL */}
      <NirfModal
        open={inviteModalOpen}
        onClose={() => {
          setInviteError(null);
          setActivationLink(null);
          setInvPassword("");
          setInviteModalOpen(false);
        }}
        title="Invite Institutional Account"
        subtitle="Activation links are generated via Supabase Auth. Passwords are never emailed."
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
              <p className="font-bold">Account provisioned successfully!</p>
              <p className="text-xs leading-relaxed text-text-primary">
                Supabase email delivery rate limit was reached, so a direct one-time activation link has been generated. Open or share this link with the user so they can set their password:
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
                  setInviteModalOpen(false);
                }}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInviteMember} className="space-y-4 text-xs">
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                Full Name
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
                Role
              </label>
              <select
                value={invRole}
                onChange={(e) =>
                  setInvRole(
                    e.target.value as "super_admin" | "dean" | "department_admin" | "coordinator" | "faculty"
                  )
                }
                className="nirf-input"
              >
                <option value="department_admin">Department Admin (HOD)</option>
                <option value="coordinator">NIRF Coordinator</option>
                <option value="faculty">Department Faculty</option>
                <option value="dean">Dean Quality (One Unified All-Departments Portal)</option>
                {member?.role === "developer" && (
                  <option value="super_admin">Super Admin (Full Institutional Administration)</option>
                )}
              </select>
            </div>
            {invRole !== "dean" && invRole !== "super_admin" && (
              <div>
                <label className="block font-bold mb-1.5 text-text-primary">
                  Department
                </label>
                <select
                  required
                  value={invDept}
                  onChange={(e) => setInvDept(e.target.value)}
                  className="nirf-input"
                >
                  <option value="">Select department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                Option: Set Password Directly (Instant Login)
              </label>
              <NirfPasswordInput
                minLength={8}
                value={invPassword}
                onChange={(e) => setInvPassword(e.target.value)}
                placeholder="Min 8 chars for instant login, or leave blank for activation link"
              />
              <p className="text-xs text-text-muted mt-1">
                Leaving blank creates an activation link. Entering a password confirms the account immediately without needing email delivery.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setInviteError(null);
                  setActivationLink(null);
                  setInvPassword("");
                  setInviteModalOpen(false);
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
                  ? "Create Active Account"
                  : "Send Invitation"}
              </button>
            </div>
          </form>
        )}
      </NirfModal>

      {/* RESET ACCESS / PASSWORD MODAL */}
      <NirfModal
        open={Boolean(resetTarget)}
        onClose={() => {
          setResetTarget(null);
          setResetResult(null);
          setResetError(null);
          setResetPassword("");
        }}
        title={`Reset Access — ${resetTarget?.full_name || ""}`}
        subtitle="Set a new password directly for immediate sign-in, or leave blank to generate a one-time Supabase recovery link."
        maxWidthClass="max-w-md"
      >
        {resetError && (
          <div
            role="alert"
            className="mb-4 rounded-[var(--r-sm)] border border-semantic-error-border bg-semantic-error-bg px-3 py-2 text-xs font-semibold text-semantic-error"
          >
            {resetError}
          </div>
        )}
        {resetResult ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-[var(--r-sm)] border border-semantic-success-border bg-semantic-success-bg p-3 text-semantic-success space-y-2">
              <p className="font-bold">
                {resetResult.mode === "password_updated"
                  ? `Password updated & confirmed for ${resetResult.email}`
                  : `Recovery link generated for ${resetResult.email}`}
              </p>
              {resetResult.activationLink && (
                <input
                  readOnly
                  value={resetResult.activationLink}
                  onClick={(e) => e.currentTarget.select()}
                  className="nirf-input font-mono text-xs"
                />
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              {resetResult.activationLink && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(resetResult.activationLink!);
                  }}
                  className="nirf-btn nirf-btn-secondary text-xs"
                >
                  Copy Link
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setResetResult(null);
                  setResetError(null);
                }}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleResetAccess} className="space-y-4 text-xs">
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                New Password (Optional — Leave blank for Recovery Link)
              </label>
              <NirfPasswordInput
                minLength={8}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Min 8 characters to set password directly"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setResetError(null);
                  setResetPassword("");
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
                  ? "Updating..."
                  : resetPassword.trim()
                  ? "Update Password"
                  : "Generate Recovery Link"}
              </button>
            </div>
          </form>
        )}
      </NirfModal>

      {/* Add Excel Module Modal */}
      <NirfModal
        open={excelModalOpen}
        title="Add Excel File(s) or Folder (.xlsx)"
        subtitle={`Active: ${modules.length} / ${MAX_EXCEL_MODULES} Excel modules · Up to ${MAX_EXCEL_MODULES} Excel dashboards supported across all roles`}
        onClose={() => {
          setExcelModalOpen(false);
          setExcelError(null);
          setUploadProgress(null);
        }}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleUploadExcelModule} className="space-y-3 text-xs">
          {excelError && (
            <div
              role="alert"
              className="p-3 rounded-[var(--r-sm)] bg-semantic-error-bg border border-semantic-error-border text-semantic-error font-semibold"
            >
              {excelError}
            </div>
          )}

          {uploadProgress && (
            <div
              role="status"
              className="p-3 rounded-[var(--r-sm)] bg-semantic-info-bg border border-semantic-info-border text-semantic-info font-semibold"
            >
              {uploadProgress}
            </div>
          )}

          {/* File + Folder Picker & Drag-Drop */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              addSelectedFiles(e.dataTransfer.files);
            }}
            className="p-4 rounded-[var(--r-md)] border border-dashed border-border-strong bg-bg-2 space-y-3 text-center"
          >
            <input
              ref={singleFileInputRef}
              type="file"
              accept=".xlsx,.xls,.xlsm"
              multiple
              className="hidden"
              onChange={(e) => {
                addSelectedFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              className="hidden"
              {...({ webkitdirectory: "", directory: "" } as React.InputHTMLAttributes<HTMLInputElement>)}
              onChange={(e) => {
                addSelectedFiles(e.target.files);
                e.target.value = "";
              }}
            />

            <p className="font-semibold text-text-primary">
              Select one or more <span className="font-mono">.xlsx</span> workbooks or an entire folder
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => singleFileInputRef.current?.click()}
                className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs"
              >
                <PortalIcon name="xl" />
                <span>Choose Excel File(s)</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => folderInputRef.current?.click()}
                className="nirf-btn nirf-btn-ghost min-h-[38px] px-3 text-xs"
              >
                <PortalIcon name="grid" />
                <span>Select Folder (.xlsx)</span>
              </button>
            </div>
          </div>

          {excelFiles.length > 0 && (() => {
            const batchMetas = computeBatchMeta(
              excelFiles,
              resolveFolderDeptMap(excelFiles)
            );
            return (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-text-primary">
                    Queued Excel Files ({excelFiles.length})
                  </span>
                  {excelFiles.length > 1 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setExcelFiles([])}
                      className="font-bold text-semantic-error hover:underline"
                    >
                      Clear all
                    </button>
                  )}
                </div>
                <div className="max-h-40 overflow-y-auto rounded-[var(--r-sm)] border border-border bg-panel-2 divide-y divide-border">
                  {excelFiles.map((f, idx) => {
                    const meta = batchMetas[idx];
                    return (
                      <div
                        key={getFileSelectionKey(f)}
                        className="px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-badge-bg text-badge-fg shrink-0">
                            {excelFiles.length === 1 ? excelCode || meta.code : meta.code}
                          </span>
                          <span className="truncate font-semibold text-text-primary">
                            {f.name}
                          </span>
                          <span className="text-text-muted shrink-0 tabular-nums">
                            ({Math.max(1, Math.round(f.size / 1024))} KB)
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setExcelFiles((prev) =>
                              prev.filter((item) => getFileSelectionKey(item) !== getFileSelectionKey(f))
                            )
                          }
                          aria-label={`Remove ${f.name}`}
                          className="text-semantic-error font-bold px-2 py-1 hover:underline shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {excelFiles.length <= 1 && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1 text-text-primary">
                    Module Code
                  </label>
                  <input
                    type="text"
                    required={excelFiles.length <= 1}
                    maxLength={16}
                    value={excelCode}
                    onChange={(e) => setExcelCode(e.target.value.toUpperCase())}
                    placeholder="e.g. GO"
                    className="nirf-input font-mono uppercase min-h-[38px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1 text-text-primary">
                    Dashboard Module Name
                  </label>
                  <input
                    type="text"
                    required={excelFiles.length <= 1}
                    value={excelName}
                    onChange={(e) => setExcelName(e.target.value)}
                    placeholder="e.g. Graduation Outcomes"
                    className="nirf-input min-h-[38px]"
                  />
                </div>
              </div>
              {excelCode.trim() &&
                modules.some((m) => m.code === excelCode.trim().toUpperCase()) && (
                  <label className="flex items-center gap-2 text-xs text-semantic-warning font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={excelReplaceExisting}
                      onChange={(e) => setExcelReplaceExisting(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    <span>
                      Replace existing module {excelCode.trim().toUpperCase()} (uncheck to auto-assign a new unique code)
                    </span>
                  </label>
                )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {excelFiles.length <= 1 && (
              <div>
                <label className="block font-bold mb-1 text-text-primary">
                  Weightage (%) (Optional)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={excelWeight}
                  onChange={(e) => setExcelWeight(e.target.value)}
                  className="nirf-input min-h-[38px]"
                />
              </div>
            )}
            <div className={excelFiles.length > 1 ? "sm:col-span-2" : ""}>
              <label className="block font-bold mb-1 text-text-primary">
                Access &amp; Workflow Scope
              </label>
              <select
                value={excelScope}
                onChange={(e) =>
                  setExcelScope(
                    e.target.value === "institutional"
                      ? "institutional"
                      : "verified-department-and-category-assignment"
                  )
                }
                className="nirf-input min-h-[38px]"
              >
                <option value="verified-department-and-category-assignment">
                  Department-Scoped (HOD &amp; Coordinator)
                </option>
                <option value="institutional">
                  Institution-Wide (Super Admin &amp; Dean Edit)
                </option>
              </select>
            </div>
          </div>

          {excelScope === "verified-department-and-category-assignment" && (
            <div className="space-y-2">
              <label className="block font-bold text-text-primary">
                Visible / Allocated Department(s)
              </label>
              <select
                value={excelDeptId}
                onChange={(e) => setExcelDeptId(e.target.value)}
                className="nirf-input min-h-[38px]"
              >
                <option value="__ALL__">All Departments (Visible to every HOD &amp; Coordinator)</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name} (Only this department)
                  </option>
                ))}
                <option value="__MULTI__">Select Multiple Specific Departments...</option>
              </select>
              {excelDeptId === "__MULTI__" && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-2.5 rounded-[var(--r-sm)] border border-border bg-bg-2 max-h-32 overflow-y-auto">
                  {departments.map((d) => {
                    const checked = excelMultiDeptIds.includes(d.id);
                    return (
                      <label
                        key={d.id}
                        className="flex items-center gap-1.5 text-xs font-semibold text-text-primary cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setExcelMultiDeptIds((prev) =>
                              e.target.checked
                                ? [...prev, d.id]
                                : prev.filter((id) => id !== d.id)
                            )
                          }
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                        <span className="truncate">{d.code}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2.5 p-2.5 rounded-[var(--r-sm)] border border-border bg-bg-2 cursor-pointer">
            <input
              type="checkbox"
              checked={excelImportRows}
              onChange={(e) => setExcelImportRows(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            <span className="font-semibold text-text-primary">
              Also import data rows currently inside selected Excel file(s)
            </span>
          </label>

          {excelImportRows && (
            <div>
              <label className="block font-bold mb-1 text-text-primary">
                Target Assessment Cycle
              </label>
              <select
                value={excelCycleId}
                onChange={(e) => setExcelCycleId(e.target.value)}
                className="nirf-input min-h-[38px]"
              >
                <option value="">Select assessment cycle</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => {
                setExcelModalOpen(false);
                setExcelError(null);
                setUploadProgress(null);
              }}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || excelFiles.length === 0}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              <PortalIcon name="xl" />
              <span>
                {busy
                  ? "Uploading..."
                  : excelFiles.length > 1
                  ? `Create ${excelFiles.length} Dashboards`
                  : "Create Module Dashboard"}
              </span>
            </button>
          </div>
        </form>
      </NirfModal>

      {/* Allocate Departments Modal */}
      <NirfModal
        open={Boolean(allocateTarget)}
        title={`Allocate Departments — ${allocateTarget?.code || ""}`}
        subtitle={allocateTarget?.name || "Choose which department dashboards see this Excel module"}
        onClose={() => setAllocateTarget(null)}
        maxWidthClass="max-w-md"
      >
        {allocateTarget && (
          <form onSubmit={handleSaveAllocation} className="space-y-4 text-xs">
            <label className="flex items-center gap-2.5 p-2.5 rounded-[var(--r-sm)] border border-border bg-bg-2 cursor-pointer font-semibold text-text-primary">
              <input
                type="checkbox"
                checked={allocateTarget.departmentIds.length === 0}
                onChange={(e) => {
                  if (e.target.checked) {
                    setAllocateTarget({ ...allocateTarget, departmentIds: [] });
                  }
                }}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>All Departments (visible to every HOD &amp; Coordinator)</span>
            </label>

            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <p className="font-bold text-text-muted uppercase tracking-wider text-[11px]">
                  Or restrict to specific department(s):
                </p>
                <UpdateStatusLegend cycleName={activeCycleName} />
              </div>
              {(() => {
                const modCats = categories.filter(
                  (c) => c.module === allocateTarget.code
                );
                return departments.map((d) => {
                  const checked = allocateTarget.departmentIds.includes(d.id);
                  const canCompareDept = !selectedScopeDept || selectedScopeDept.id === d.id;
                  const deptModStatus = canCompareDept
                    ? getModuleUpdateStatus(
                        modCats,
                        countsByDeptMap.get(d.id) || emptyCountMap
                      )
                    : null;
                  return (
                    <label
                      key={d.id}
                      className={`flex items-center justify-between gap-2.5 p-2 rounded-[var(--r-sm)] border hover:border-border-strong cursor-pointer ${
                        deptModStatus
                          ? updateSurfaceClass(deptModStatus.state)
                          : "border-border bg-panel-2"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? Array.from(new Set([...allocateTarget.departmentIds, d.id]))
                              : allocateTarget.departmentIds.filter((id) => id !== d.id);
                            setAllocateTarget({ ...allocateTarget, departmentIds: next });
                          }}
                          className="h-4 w-4 accent-[var(--accent)] shrink-0"
                        />
                        <span className="font-mono font-bold text-accent-text shrink-0">{d.code}</span>
                        <span className="text-text-primary truncate">{d.name}</span>
                      </span>
                      {deptModStatus && (
                        <UpdateStatusBadge
                          status={deptModStatus}
                          showCounts
                          noun="sheets"
                        />
                      )}
                    </label>
                  );
                });
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setAllocateTarget(null)}
                className="nirf-btn nirf-btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                {busy ? "Saving..." : "Save Allocation"}
              </button>
            </div>
          </form>
        )}
      </NirfModal>

      {/* Confirm Remove Excel Module Modal */}
      <NirfModal
        open={Boolean(removeModuleCode)}
        title={`Remove Module ${removeModuleCode || ""}?`}
        subtitle="Removes this Excel module across Super Admin, Dean, HODs, and Coordinators"
        onClose={() => setRemoveModuleCode(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-text-muted">
            Module <strong className="text-text-primary">{removeModuleCode}</strong> will be removed from all dashboards. Its worksheets, records and documents are archived, not deleted. You can bring it back from Removed Modules.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => setRemoveModuleCode(null)}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRemoveExcelModule("single")}
              className="nirf-btn nirf-btn-danger text-xs"
            >
              {busy ? "Removing..." : "Remove Module"}
            </button>
          </div>
        </div>
      </NirfModal>

      {/* Update Existing Excel Template Modal */}
      <TemplateUpdateModal
        target={updateTemplateTarget}
        onClose={() => setUpdateTemplateTarget(null)}
        cycleId={activeCycleId || cycles[0]?.id || ""}
        onUpdated={(msg) => {
          setBanner({ tone: "success", text: msg });
          void refreshWorkspace();
        }}
      />

      {canDeleteExcel && (
        <RemovedModulesModal
          open={removedModulesOpen}
          onClose={() => setRemovedModulesOpen(false)}
          onRestored={(text) => {
            setBanner({ tone: "success", text });
            void refreshWorkspace();
          }}
        />
      )}

      {/* Confirm Remove All Excel Modules Modal */}
      <NirfModal
        open={removeAllOpen}
        title="Archive All Excel Modules & Records?"
        subtitle="Applies immediately across Super Admin, Dean, HODs, and Coordinators"
        onClose={() => setRemoveAllOpen(false)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-text-muted">
            All <strong className="text-text-primary">{modules.length} uploaded Excel module(s)</strong>, their worksheet schemas, all{" "}
            <strong className="text-text-primary">{totalCommittedRecords.toLocaleString()} database record(s)</strong>, and their supporting documents will be archived and removed from every dashboard so you can upload fresh Excel files. Nothing is deleted. You can bring modules back from Removed Modules.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => setRemoveAllOpen(false)}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRemoveExcelModule("all")}
              className="nirf-btn nirf-btn-danger text-xs"
            >
              {busy ? "Archiving..." : "Archive Everything"}
            </button>
          </div>
        </div>
      </NirfModal>

      {/* ALL DEPARTMENTS QUICK MANAGE MODAL */}
      <NirfModal
        open={manageDeptsOpen}
        title={`All Institutional Departments (${departments.length})`}
        subtitle="View, edit, or archive existing and newly created departments"
        onClose={() => setManageDeptsOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <input
              type="search"
              value={deptSearch}
              onChange={(e) => setDeptSearch(e.target.value)}
              placeholder="Search departments by code or name..."
              aria-label="Search departments"
              className="nirf-input min-h-[38px] text-xs"
            />
            <button
              type="button"
              onClick={() => {
                setManageDeptsOpen(false);
                setDeptModalOpen(true);
              }}
              className="nirf-btn nirf-btn-primary min-h-[38px] px-3.5 text-xs shrink-0"
            >
              <PortalIcon name="inst" />
              <span>+ Add Department</span>
            </button>
          </div>

          {departments.length === 0 ? (
            <p className="text-text-muted py-6 text-center">
              No departments created yet.
            </p>
          ) : (
            <div className="table-scroll max-h-80 overflow-y-auto rounded-[var(--r-sm)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Department Name</th>
                    <th className="text-right">Staff</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {departments
                    .filter((d) => {
                      const q = deptSearch.trim().toLowerCase();
                      return !q || `${d.code} ${d.name}`.toLowerCase().includes(q);
                    })
                    .map((d) => (
                      <tr key={d.id}>
                        <td className="font-mono font-bold text-accent-text whitespace-nowrap">
                          {d.code}
                        </td>
                        <td className="font-semibold text-text-primary">{d.name}</td>
                        <td className="text-right tabular-nums text-text-muted">
                          {visibleDirectoryMembers.filter((m) => m.department_id === d.id).length}
                        </td>
                        <td className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setManageDeptsOpen(false);
                                setEditDeptTarget({
                                  id: d.id,
                                  code: d.code,
                                  name: d.name,
                                });
                              }}
                              className="nirf-btn nirf-btn-ghost min-h-[34px] px-2 text-xs text-accent-text"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setManageDeptsOpen(false);
                                setDeleteDeptForce(false);
                                setDeleteDeptError(null);
                                setDeleteDeptTarget({
                                  id: d.id,
                                  code: d.code,
                                  name: d.name,
                                });
                              }}
                              className="nirf-btn nirf-btn-ghost min-h-[34px] px-2 text-xs text-semantic-error"
                            >
                              Archive
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </NirfModal>

      {/* EDIT DEPARTMENT MODAL */}
      <NirfModal
        open={Boolean(editDeptTarget)}
        title={`Edit Department — ${editDeptTarget?.code || ""}`}
        subtitle="Update department code or name across the institutional portal"
        onClose={() => {
          setEditDeptTarget(null);
          setEditDeptError(null);
        }}
        maxWidthClass="max-w-md"
      >
        {editDeptTarget && (
          <form onSubmit={handleUpdateDepartment} className="space-y-4 text-xs">
            {editDeptError && (
              <div
                role="alert"
                className="p-3 rounded-[var(--r-sm)] bg-semantic-error-bg border border-semantic-error-border text-semantic-error font-semibold"
              >
                {editDeptError}
              </div>
            )}
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                Department Code
              </label>
              <input
                required
                maxLength={32}
                value={editDeptTarget.code}
                onChange={(e) =>
                  setEditDeptTarget({
                    ...editDeptTarget,
                    code: e.target.value.toUpperCase(),
                  })
                }
                className="nirf-input font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-bold mb-1.5 text-text-primary">
                Department Name
              </label>
              <input
                required
                maxLength={160}
                value={editDeptTarget.name}
                onChange={(e) =>
                  setEditDeptTarget({ ...editDeptTarget, name: e.target.value })
                }
                className="nirf-input"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setEditDeptTarget(null);
                  setEditDeptError(null);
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
                {busy ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        )}
      </NirfModal>

      {/* DELETE DEPARTMENT MODAL */}
      <NirfModal
        open={Boolean(deleteDeptTarget)}
        title={`Archive Department ${deleteDeptTarget?.code || ""}?`}
        subtitle={deleteDeptTarget?.name}
        onClose={() => {
          setDeleteDeptTarget(null);
          setDeleteDeptForce(false);
          setDeleteDeptError(null);
        }}
        maxWidthClass="max-w-md"
      >
        {deleteDeptTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-text-muted">
              You are about to remove <strong className="text-text-primary">{deleteDeptTarget.code} — {deleteDeptTarget.name}</strong> from institutional departments. Excel modules used only by this department are archived with it. Nothing is deleted.
            </p>
            {deleteDeptError && (
              <div
                role="alert"
                className="p-3 rounded-[var(--r-sm)] bg-semantic-error-bg border border-semantic-error-border text-semantic-error font-semibold"
              >
                {deleteDeptError}
              </div>
            )}
            <label className="flex items-start gap-2.5 p-2.5 rounded-[var(--r-sm)] border border-border bg-bg-2 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteDeptForce}
                onChange={(e) => setDeleteDeptForce(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              />
              <span className="text-text-primary font-semibold">
                Also archive its records and documents, and disable its member accounts
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setDeleteDeptTarget(null);
                  setDeleteDeptForce(false);
                  setDeleteDeptError(null);
                }}
                className="nirf-btn nirf-btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeleteDepartment()}
                className="nirf-btn nirf-btn-danger text-xs"
              >
                {busy ? "Archiving..." : "Archive Department"}
              </button>
            </div>
          </div>
        )}
      </NirfModal>

      {/* DELETE MEMBER ACCOUNT MODAL */}
      <NirfModal
        open={Boolean(deleteMemberTarget)}
        title="Delete Member Account?"
        subtitle={deleteMemberTarget?.full_name}
        onClose={() => setDeleteMemberTarget(null)}
        maxWidthClass="max-w-md"
      >
        {deleteMemberTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-text-muted">
              Permanently delete{" "}
              <strong className="text-text-primary">{deleteMemberTarget.full_name}</strong>{" "}
              (
              {roleNames[deleteMemberTarget.role as keyof typeof roleNames] ||
                deleteMemberTarget.role}
              ) and revoke their portal login access?
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setDeleteMemberTarget(null)}
                className="nirf-btn nirf-btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeleteMember()}
                className="nirf-btn nirf-btn-danger text-xs"
              >
                {busy ? "Deleting..." : "Delete Account"}
              </button>
            </div>
          </div>
        )}
      </NirfModal>
    </div>
  );
}
