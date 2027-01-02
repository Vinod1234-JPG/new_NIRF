"use client";

import React, { useMemo, useState, useEffect, useCallback } from "react";
import { CalculationSheetNotice } from "@/components/category/calculation-sheet-notice";
import { CalculatedResultsCard } from "@/components/category/calculated-results-card";
import { OfficialScoresCard } from "@/components/category/official-scores-card";
import type { OfficialInputState } from "@/features/portal/official-scores";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { downloadModuleResults, saveDownload } from "@/features/faculty/download-results";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePlatform } from "@/context/platform-context";
import { fetchPortalJson } from "@/lib/query-client";
import {
  canWrite,
  findEquivalentModuleInScope,
  recordSchema,
  Category,
  RecordData,
} from "@/features/portal/model";
import {
  buildRecordCountByCategoryMap,
  getCategoryUpdateStatus,
  isWritableWorksheetCategory,
  updateStatusText,
} from "@/features/portal/update-status";
import { updatePillClass } from "@/components/ui/update-status-badge";
import { PortalIcon } from "@/components/landing/portal-theme";
import {
  NirfModal,
  NirfSkeleton,
  useChartTokens,
} from "@/components/ui/nirf-ui";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import type { TemplateUpdateTarget } from "@/components/ui/template-update-modal";
import {
  SafeExcelEvaluator,
  formatFormulaDisplayValue,
  type ModuleEvaluationReport,
} from "@/formula-engine/excel-evaluator";
import {
  postFormDataWithRetry,
  snapshotExcelFileAsBlob,
} from "@/lib/excel/upload-helper";
import { formatDate, formatDateTime, formatDateValue } from "@/lib/format-date";
import { approvalStageBadgeMeta, isReturnedStage } from "@/features/portal/pipeline";
import {
  canRaiseQueryRole,
  queryStatusMeta,
  reviewerRoleLabel,
  type PortalQuery,
} from "@/features/queries/types";
import { usePortalQueries } from "@/features/queries/use-portal-queries";
import type { RaiseQueryTarget } from "@/components/queries/raise-query-modal";

const EMPTY_RECORDS: RecordData[] = [];
const EMPTY_DISTRIBUTION: Array<{ label: string; records: number }> = [];
const EMPTY_FORMULAS: Array<{ cell: string; normalizedExpression: string; status: string }> = [];

const RaiseQueryModal = dynamic(
  () => import("@/components/queries/raise-query-modal").then((m) => m.RaiseQueryModal),
  { ssr: false }
);

const LiveFormulaPanel = dynamic(
  () => import("@/components/ui/live-formula-panel").then((m) => m.LiveFormulaPanel),
  { ssr: false, loading: () => <NirfSkeleton className="h-28 w-full rounded-[var(--r-md)]" /> }
);

const LazyBarChart = dynamic(
  () => import("@/components/ui/nirf-bar-chart").then((m) => m.NirfBarChart),
  { ssr: false, loading: () => <NirfSkeleton className="h-60 w-full rounded-[var(--r-md)]" /> }
);

const TemplateUpdateModal = dynamic(
  () => import("@/components/ui/template-update-modal").then((m) => m.TemplateUpdateModal),
  { ssr: false }
);

interface CategoryWorkspaceProps {
  moduleCode: string;
  initialCategoryId?: string;
}

export function CategoryModuleWorkspace({
  moduleCode,
  initialCategoryId,
}: CategoryWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryCat = searchParams.get("category");
  // Opened from the Dean / Super Admin sheet picker: show only the chosen sheet.
  const onlyChosenSheet = searchParams.get("only") === "1" && Boolean(queryCat);
  const deepRecordId = searchParams.get("record") || "";
  const deepFieldKey = searchParams.get("field") || "";
  const deepQueryId = searchParams.get("query") || "";
  const chartTokens = useChartTokens();

  const {
    sessionStatus,
    backendConfigured,
    isLoadingData,
    member,
    departments,
    cycles,
    activeCycleId,
    activeDepartmentId,
    overview,
    assignments,
    modules,
    categories,
    categoryById,
    refreshWorkspace,
  } = usePlatform();

  const countsByCategory = useMemo(() => {
    const scopeDept =
      member?.role === "department_admin" ||
      member?.role === "coordinator" ||
      member?.role === "faculty"
        ? member.department_id
        : activeDepartmentId || null;
    return buildRecordCountByCategoryMap(overview, scopeDept);
  }, [overview, member?.role, member?.department_id, activeDepartmentId]);

  const matchedInitialCat = initialCategoryId ? categoryById(initialCategoryId) : undefined;
  const effectiveModuleCode = moduleCode || matchedInitialCat?.module || modules[0]?.code || "";
  const moduleMeta = modules.find((m) => m.code === effectiveModuleCode);
  const moduleCategories = categories.filter((c) => c.module === effectiveModuleCode);

  const [activeCategoryId, setActiveCategoryId] = useState<string>(() => {
    if (initialCategoryId) return initialCategoryId;
    if (queryCat) return queryCat;
    return "";
  });
  const lastAppliedQueryCatRef = React.useRef<string | null>(null);

  // Dean / Super Admin: choosing a sheet shows ONLY that sheet (other sheets hidden),
  // with a sheet switcher to pick another one. Other roles keep the normal tabs.
  const sheetOnlyForRole = ["dean", "super_admin", "developer"].includes(member?.role || "");
  const selectSheet = (id: string) => {
    setActiveCategoryId(id);
    if (sheetOnlyForRole && typeof window !== "undefined") {
      lastAppliedQueryCatRef.current = id;
      router.replace(
        `${window.location.pathname}?category=${encodeURIComponent(id)}&only=1`,
        { scroll: false }
      );
    }
  };

  useEffect(() => {
    if (queryCat && queryCat !== lastAppliedQueryCatRef.current) {
      if (categoryById(queryCat)?.module === effectiveModuleCode) {
        lastAppliedQueryCatRef.current = queryCat;
        setActiveCategoryId(queryCat);
        return;
      }
    }
    if (!queryCat) {
      lastAppliedQueryCatRef.current = null;
    }
    if (
      moduleCategories.length > 0 &&
      !moduleCategories.some((c) => c.id === activeCategoryId)
    ) {
      setActiveCategoryId(moduleCategories[0].id);
    }
  }, [queryCat, effectiveModuleCode, moduleCategories, activeCategoryId, categoryById]);

  const activeCategory: Category | undefined =
    categoryById(activeCategoryId) || moduleCategories[0];

  const lastValidModuleRef = React.useRef<{ code: string; name: string } | null>(null);
  const lastActiveCatNameRef = React.useRef<string>("");
  useEffect(() => {
    if (moduleMeta) {
      lastValidModuleRef.current = { code: moduleMeta.code, name: moduleMeta.name };
    }
    if (activeCategory?.name) {
      lastActiveCatNameRef.current = activeCategory.name;
    }
  }, [moduleMeta, activeCategory?.name]);

  const equivalentTargetModule =
    sessionStatus === "authenticated" &&
    !isLoadingData &&
    (member?.role === "super_admin" || member?.role === "developer" || member?.role === "dean") &&
    Boolean(activeDepartmentId) &&
    !moduleMeta &&
    modules.length > 0
      ? findEquivalentModuleInScope(
          effectiveModuleCode,
          modules,
          lastValidModuleRef.current?.name
        )
      : undefined;

  useEffect(() => {
    if (!equivalentTargetModule) return;
    const desiredCatName = lastActiveCatNameRef.current.trim().toLowerCase();
    const targetModCats = categories.filter(
      (c) => c.module === equivalentTargetModule.code
    );
    const matchedSheet = desiredCatName
      ? targetModCats.find((c) => c.name.trim().toLowerCase() === desiredCatName)
      : undefined;
    const nextHref = matchedSheet
      ? `/workbooks/${encodeURIComponent(
          equivalentTargetModule.code
        )}?category=${encodeURIComponent(matchedSheet.id)}`
      : `/workbooks/${encodeURIComponent(equivalentTargetModule.code)}`;
    router.replace(nextHref);
  }, [equivalentTargetModule, categories, router]);

  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(100);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  const [actionBanner, setActionBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const [showDistTable, setShowDistTable] = useState(false);
  const [updateTemplateTarget, setUpdateTemplateTarget] =
    useState<TemplateUpdateTarget | null>(null);

  const inputFields = (activeCategory?.fields || []).filter((f) => !f.computed);
  const computedFields = (activeCategory?.fields || []).filter((f) => f.computed);
  const allTableFields = activeCategory?.fields || [];
  const [visibleKeys, setVisibleKeys] = useState<string[]>([]);
  const [showColPicker, setShowColPicker] = useState(false);

  const [detailRecord, setDetailRecord] = useState<RecordData | null>(null);
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editingRecord, setEditingRecord] = useState<RecordData | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string | number>>({});
  const [formDeptId, setFormDeptId] = useState("");
  const [formCycleId, setFormCycleId] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importScope, setImportScope] = useState<"category" | "workbook">("category");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<{
    added: number;
    updated?: number;
    rejected: number;
    isValid: boolean;
    errors: string[];
    sheets?: Array<{
      categoryId: string;
      sheetName: string;
      status: "valid" | "error" | "skipped_readonly" | "skipped_scope";
      note?: string;
      addedCount: number;
      rejectedCount: number;
    }>;
  } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [dedupeBusy, setDedupeBusy] = useState(false);
  const [pendingDashboardSync, setPendingDashboardSync] = useState(0);
  const [syncBusy, setSyncBusy] = useState(false);
  const [renderLimit, setRenderLimit] = useState(80);
  const [raiseQueryTarget, setRaiseQueryTarget] = useState<RaiseQueryTarget | null>(null);
  const [locateRecordId, setLocateRecordId] = useState<string>("");
  const [highlightedRecordId, setHighlightedRecordId] = useState<string>("");
  const [highlightedFieldKey, setHighlightedFieldKey] = useState<string>("");
  const [activeQueryReply, setActiveQueryReply] = useState("");
  const [queryActionBusy, setQueryActionBusy] = useState<string | null>(null);
  const lastScrolledRecordRef = React.useRef<string>("");
  const saveLockRef = React.useRef(false);
  const archiveLockRef = React.useRef(false);
  const importLockRef = React.useRef(false);
  const dedupeLockRef = React.useRef(false);

  const activeCategoryFieldKeySig = activeCategory?.fields.map((f) => f.key).join(",") || "";
  const activeCategoryIdKey = activeCategory?.id || "";

  useEffect(() => {
    if (!activeCategoryIdKey) return;
    setVisibleKeys(activeCategoryFieldKeySig ? activeCategoryFieldKeySig.split(",") : []);
    setPage(0);
    setSearchQuery("");
    setDetailRecord(null);
    setRenderLimit(80);
    setPendingDashboardSync(0);
  }, [activeCategoryIdKey, activeCategoryFieldKeySig]);

  // Developer has every Super Admin power (owner decision, 2026-12-06).
  const role = member?.role === "developer" ? "super_admin" : member?.role;
  const isDean = role === "dean";
  const canRaiseQueries = canRaiseQueryRole(member?.role);
  const assignedIds = assignments
    .filter((a) => a.user_id === member?.user_id)
    .map((a) => a.category_id);

  const isCalculated = Boolean(activeCategory) && isCalculationSheet(activeCategory!);
  // Faculty read calculation sheets and never fill them; the server refuses it as well.
  const viewsResultsOnly = role === "faculty" && isCalculated;
  const isUnlocked = (cat: Category) =>
    assignedIds.includes(cat.id) && !(role === "faculty" && isCalculationSheet(cat));

  const userCanAccessRecords =
    Boolean(member) &&
    Boolean(activeCategory) &&
    (role === "super_admin" ||
      role === "dean" ||
      activeCategory?.view === "guidance" ||
      (activeCategory?.scope === "verified-department-and-category-assignment" &&
        (role === "department_admin" ||
          isUnlocked(activeCategory))));

  const userCanWriteCategory =
    Boolean(member) &&
    Boolean(activeCategory) &&
    canWrite(role) &&
    !["guidance", "analytics"].includes(activeCategory?.view || "") &&
    (role === "super_admin" ||
      role === "dean" ||
      (activeCategory?.scope === "verified-department-and-category-assignment" &&
        (role === "department_admin" ||
          isUnlocked(activeCategory))));

  const userCanWriteAnyInModule =
    Boolean(member) &&
    canWrite(role) &&
    moduleCategories.some(
      (cat) =>
        !["guidance", "analytics"].includes(cat.view) &&
        (role === "super_admin" ||
          role === "dean" ||
          (cat.scope === "verified-department-and-category-assignment" &&
            (role === "department_admin" || isUnlocked(cat))))
    );

  const groupField = activeCategory?.fields.find(
    (f) =>
      !f.computed &&
      /Level \(|Appointment Type|Publication Type|Gender|Stakeholder category|Financial Year|Academic Year|Reporting Period|Origin category|Status at|Mode|Patent Status/i.test(
        f.label
      )
  );

  const resolvedCategoryId = activeCategory?.id || "";
  const activeCategoryName = activeCategory?.name || "";
  const activeCategoryFormulaCount = activeCategory?.formulaCount || 0;
  const activeCategoryView = activeCategory?.view || "";
  const groupFieldKey = groupField?.key || "";
  const effectiveQueryDept =
    member?.role === "department_admin" ||
    member?.role === "coordinator" ||
    member?.role === "faculty"
      ? member.department_id || ""
      : activeDepartmentId || "";

  const formulasQuery = useQuery({
    queryKey: [
      "portal",
      "formulas",
      { workbook: effectiveModuleCode, sheet: activeCategoryName },
    ],
    enabled: Boolean(resolvedCategoryId) && activeCategoryFormulaCount > 0,
    staleTime: 10 * 60_000,
    queryFn: ({ signal }) =>
      fetchPortalJson<{
        items?: Array<{ cell: string; normalizedExpression: string; status: string }>;
      }>(
        `/api/portal/formulas?workbook=${encodeURIComponent(
          effectiveModuleCode
        )}&sheet=${encodeURIComponent(activeCategoryName)}&limit=15`,
        signal
      ),
  });
  const sheetFormulas =
    activeCategoryFormulaCount > 0
      ? formulasQuery.data?.items || EMPTY_FORMULAS
      : EMPTY_FORMULAS;

  const canFetchCategoryAnalytics =
    Boolean(resolvedCategoryId) &&
    sessionStatus === "authenticated" &&
    userCanAccessRecords &&
    activeCategoryView !== "guidance";

  // Changes whenever anybody adds, edits or imports rows, so the results are calculated again.
  const dataSignature = useMemo(
    () => overview.map((o) => `${o.category_id}:${o.records}:${o.last_updated}`).join("|"),
    [overview]
  );
  const moduleEvalQuery = useQuery({
    queryKey: [
      "portal",
      "module_eval",
      {
        module: effectiveModuleCode,
        cycle: activeCycleId || "",
        department: effectiveQueryDept,
        sig: moduleMeta?.updatedAt || moduleMeta?.sha256 || "",
        dataSignature,
      },
    ],
    enabled:
      Boolean(effectiveModuleCode) &&
      sessionStatus === "authenticated" &&
      (userCanAccessRecords || viewsResultsOnly),
    queryFn: ({ signal }) => {
      const eqs = new URLSearchParams({
        action: "module_eval",
        module: effectiveModuleCode,
      });
      if (activeCycleId) eqs.set("cycle", activeCycleId);
      if (activeDepartmentId) eqs.set("department", activeDepartmentId);
      return fetchPortalJson<{
        report?: ModuleEvaluationReport | null;
        officialInputs?: OfficialInputState[];
        officialDepartment?: string | null;
      }>(
        `/api/portal?${eqs.toString()}`,
        signal
      );
    },
  });
  const moduleEval = moduleEvalQuery.data?.report || null;
  const officialInputs = (moduleEvalQuery.data?.officialInputs || []).filter(
    (i) => i.showOnId === activeCategory?.id
  );

  const distributionQuery = useQuery({
    queryKey: [
      "portal",
      "distribution",
      {
        category: resolvedCategoryId,
        field: groupFieldKey,
        cycle: activeCycleId || "",
        department: effectiveQueryDept,
        count: countsByCategory.get(resolvedCategoryId) ?? 0,
      },
    ],
    enabled: canFetchCategoryAnalytics && Boolean(groupFieldKey),
    staleTime: 2 * 60_000,
    queryFn: async ({ signal }) => {
      const dqs = new URLSearchParams({
        action: "distribution",
        category: resolvedCategoryId,
        field: groupFieldKey,
      });
      if (activeCycleId) dqs.set("cycle", activeCycleId);
      if (activeDepartmentId) dqs.set("department", activeDepartmentId);
      const json = await fetchPortalJson<{
        data?: Array<{ label: string; records: number | string }>;
      }>(`/api/portal?${dqs.toString()}`, signal);
      return (json.data || []).map((item) => ({
        label: item.label,
        records: Number(item.records),
      }));
    },
  });
  const distribution =
    canFetchCategoryAnalytics && groupFieldKey
      ? distributionQuery.data || EMPTY_DISTRIBUTION
      : EMPTY_DISTRIBUTION;

  const {
    queries: categoryQueries,
    resolveQuery,
    closeQuery,
    reopenQuery,
  } = usePortalQueries({
    categoryId: resolvedCategoryId,
    enabled: Boolean(resolvedCategoryId) && sessionStatus === "authenticated",
  });

  const queriesByRecordId = useMemo(() => {
    const map = new Map<string, PortalQuery[]>();
    for (const q of categoryQueries) {
      if (!q.record_id) continue;
      const list = map.get(q.record_id) || [];
      list.push(q);
      map.set(q.record_id, list);
    }
    return map;
  }, [categoryQueries]);

  const focusedQuery = useMemo(() => {
    if (deepQueryId) {
      const hit = categoryQueries.find((q) => q.id === deepQueryId);
      if (hit) return hit;
    }
    if (highlightedRecordId) {
      const openForRec = categoryQueries.find(
        (q) => q.record_id === highlightedRecordId && q.status !== "closed"
      );
      if (openForRec) return openForRec;
    }
    return categoryQueries.find((q) => q.status === "open") || null;
  }, [categoryQueries, deepQueryId, highlightedRecordId]);

  useEffect(() => {
    if (deepRecordId) {
      setLocateRecordId(deepRecordId);
      setHighlightedRecordId(deepRecordId);
      setHighlightedFieldKey(deepFieldKey);
      lastScrolledRecordRef.current = "";
    } else if (focusedQuery?.record_id) {
      setHighlightedRecordId((prev) => prev || focusedQuery.record_id || "");
      setHighlightedFieldKey((prev) => prev || focusedQuery.field_key || "");
    }
  }, [deepRecordId, deepFieldKey, focusedQuery?.record_id, focusedQuery?.field_key]);

  const activeLocateParam = locateRecordId && !debouncedSearch ? locateRecordId : "";

  const recordsQueryKey = useMemo(
    () =>
      [
        "portal",
        "records",
        {
          category: resolvedCategoryId,
          page,
          pageSize,
          search: debouncedSearch,
          archived: showArchived,
          cycle: activeCycleId || "",
          department: effectiveQueryDept,
          locate: activeLocateParam,
        },
      ] as const,
    [
      resolvedCategoryId,
      page,
      pageSize,
      debouncedSearch,
      showArchived,
      activeCycleId,
      effectiveQueryDept,
      activeLocateParam,
    ]
  );

  const recordsQuery = useQuery({
    queryKey: recordsQueryKey,
    enabled: canFetchCategoryAnalytics,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams({
        action: "records",
        category: resolvedCategoryId,
        page: String(page),
        pageSize: String(pageSize),
        search: debouncedSearch,
        archived: String(showArchived),
      });
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (activeDepartmentId) qs.set("department", activeDepartmentId);
      if (activeLocateParam) qs.set("locateRecord", activeLocateParam);
      return fetchPortalJson<{
        data: RecordData[];
        total: number;
        resolvedPage?: number;
      }>(`/api/portal?${qs.toString()}`, signal);
    },
  });

  const records = canFetchCategoryAnalytics
    ? recordsQuery.data?.data ?? EMPTY_RECORDS
    : EMPTY_RECORDS;
  const totalRecords = canFetchCategoryAnalytics
    ? recordsQuery.data?.total ?? 0
    : 0;
  const loadingRecords = canFetchCategoryAnalytics && recordsQuery.isPending;
  const recordsError =
    canFetchCategoryAnalytics && recordsQuery.error instanceof Error
      ? recordsQuery.error.message
      : null;

  const resolvedLocatePage = recordsQuery.data?.resolvedPage;
  useEffect(() => {
    if (!locateRecordId || typeof resolvedLocatePage !== "number") return;
    if (resolvedLocatePage !== page) {
      setPage(resolvedLocatePage);
      return;
    }
    const idx = records.findIndex((r) => r.id === locateRecordId);
    if (idx >= 0) {
      if (idx >= renderLimit) {
        setRenderLimit(idx + 25);
        return;
      }
      if (lastScrolledRecordRef.current !== locateRecordId) {
        lastScrolledRecordRef.current = locateRecordId;
        window.requestAnimationFrame(() => {
          const el = document.querySelector(`[data-record-id="${locateRecordId}"]`);
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
      }
      setLocateRecordId("");
    }
  }, [locateRecordId, resolvedLocatePage, page, records, renderLimit]);

  const handleBannerQueryAction = async (
    q: PortalQuery,
    action: "resolve" | "close" | "reopen"
  ) => {
    if (queryActionBusy) return;
    setQueryActionBusy(q.id);
    try {
      if (action === "resolve") {
        await resolveQuery(q.id, activeQueryReply.trim() || undefined);
        setActiveQueryReply("");
        setActionBanner({
          tone: "success",
          text: `Marked query on "${q.category_name}" as fixed for reviewer verification.`,
        });
      } else if (action === "close") {
        await closeQuery(q.id);
        setActionBanner({
          tone: "success",
          text: `Verified and closed query on "${q.category_name}".`,
        });
      } else {
        await reopenQuery(q.id);
        setActionBanner({
          tone: "success",
          text: `Reopened query on "${q.category_name}" for Coordinator correction.`,
        });
      }
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Unable to update query.",
      });
    } finally {
      setQueryActionBusy(null);
    }
  };

  const loadCategoryData = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["portal", "records"] }),
      queryClient.invalidateQueries({ queryKey: ["portal", "module_eval"] }),
      queryClient.invalidateQueries({ queryKey: ["portal", "distribution"] }),
      queryClient.invalidateQueries({ queryKey: ["portal", "evaluate_all"] }),
    ]);
  }, [queryClient]);

  useEffect(() => {
    setFormCycleId((prev) => activeCycleId || prev || cycles[0]?.id || "");
  }, [activeCycleId, cycles]);

  useEffect(() => {
    setPage(0);
    setRenderLimit(80);
  }, [activeCycleId, activeDepartmentId]);

  // On a calculation sheet the records list matters only when official scores were typed in.
  const showRecordsTable =
    !isCalculated ||
    (!viewsResultsOnly &&
      (!userCanAccessRecords ||
        (records.length > 0 && !recordsQuery.isPlaceholderData) ||
        Boolean(searchQuery) ||
        showArchived ||
        Boolean(recordsError) ||
        pendingDashboardSync > 0 ||
        Boolean(focusedQuery && focusedQuery.status !== "closed")));

  const visibleRecords = useMemo(
    () => records.slice(0, renderLimit),
    [records, renderLimit]
  );

  const openAddModal = () => {
    setFormError(null);
    setEditingRecord(null);
    setFormValues({});
    setFormDeptId(member?.department_id || activeDepartmentId || "");
    setFormCycleId(activeCycleId || cycles[0]?.id || "");
    setFormMode("add");
  };

  const openEditModal = (rec: RecordData) => {
    setFormError(null);
    setEditingRecord(rec);
    setFormValues({ ...rec.values });
    setFormDeptId(rec.department_id || member?.department_id || "");
    setFormCycleId(rec.cycle_id);
    setFormMode("edit");
    setDetailRecord(null);
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLockRef.current || formBusy) return;
    setFormError(null);

    const effectiveCycle = editingRecord?.cycle_id || formCycleId;
    if (!effectiveCycle) {
      setFormError("Select an assessment cycle before saving.");
      return;
    }
    if (
      activeCategory.scope === "verified-department-and-category-assignment" &&
      !formDeptId
    ) {
      setFormError("Select the owning department for this category.");
      return;
    }

    const parsed = recordSchema(activeCategory).safeParse(formValues);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || "Validation failed.");
      return;
    }

    saveLockRef.current = true;
    setFormBusy(true);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          category: activeCategory.id,
          cycle: effectiveCycle,
          department:
            activeCategory.scope === "institutional" ? null : formDeptId || null,
          values: parsed.data,
          id: editingRecord?.id,
          revision: editingRecord?.revision,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Database rejected record save.");
      }
      const stageMeta = json.approvalStage
        ? approvalStageBadgeMeta(json.approvalStage)
        : null;
      setFormMode(null);
      setActionBanner({
        tone: "success",
        text:
          stageMeta && json.approvalStage !== "approved"
            ? `Record saved and queued for: ${stageMeta.label}.`
            : "Record validated and committed to Supabase. Dashboards updated.",
      });
      await Promise.all([
        loadCategoryData(),
        refreshWorkspace({ silent: true }),
        queryClient.invalidateQueries({ queryKey: ["portal", "pipeline"] }),
      ]);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save record."
      );
    } finally {
      saveLockRef.current = false;
      setFormBusy(false);
    }
  };

  // Inline editing: saves quietly in-place without triggering a full-page refresh,
  // then lets the user click "Confirm to All Dashboards" when all edits are complete.
  const [cellEdit, setCellEdit] = useState<{ recId: string; key: string; value: string } | null>(null);
  const [cellBusy, setCellBusy] = useState<string | null>(null);
  const cellLockRef = React.useRef(false);
  const canEditCells = userCanWriteCategory && !showArchived;

  const handleConfirmDashboardSync = async () => {
    if (syncBusy) return;
    const syncedCount = pendingDashboardSync;
    setSyncBusy(true);
    try {
      await Promise.all([loadCategoryData(), refreshWorkspace({ silent: true })]);
      setPendingDashboardSync(0);
      setActionBanner({
        tone: "success",
        text: `Confirmed! ${
          syncedCount > 0 ? `${syncedCount} edit(s)` : "Changes"
        } synced across Super Admin, Dean, HOD, Coordinator, Analytics, and Excel exports.`,
      });
    } finally {
      setSyncBusy(false);
    }
  };

  const startCellEdit = (rec: RecordData, f: Category["fields"][number]) => {
    if (!canEditCells || f.computed || cellBusy) return;
    const raw = rec.values?.[f.key];
    setCellEdit({ recId: rec.id, key: f.key, value: raw === undefined || raw === null ? "" : String(raw) });
  };

  const commitCellEdit = async () => {
    const edit = cellEdit;
    if (!edit || cellLockRef.current) return;
    const rec = records.find((r) => r.id === edit.recId);
    const before = rec?.values?.[edit.key];
    if (!rec || String(before ?? "") === edit.value) {
      setCellEdit(null);
      return;
    }
    const nextValues = { ...rec.values, [edit.key]: edit.value };
    const parsed = recordSchema(activeCategory).safeParse(nextValues);
    if (!parsed.success) {
      setActionBanner({ tone: "error", text: parsed.error.issues[0]?.message || "That value is not valid." });
      return;
    }
    cellLockRef.current = true;
    setCellBusy(`${edit.recId}:${edit.key}`);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          category: activeCategory.id,
          cycle: rec.cycle_id,
          department: rec.department_id,
          values: parsed.data,
          id: rec.id,
          revision: rec.revision,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "The change could not be saved.");
      const saved = (Array.isArray(json.data) ? json.data[0] : json.data) as Partial<RecordData> | undefined;
      queryClient.setQueryData<{ data: RecordData[]; total: number }>(
        recordsQueryKey,
        (prev) =>
          prev
            ? {
                ...prev,
                data: prev.data.map((r) =>
                  r.id === rec.id
                    ? {
                        ...r,
                        values: (saved?.values as RecordData["values"]) || parsed.data,
                        revision:
                          typeof saved?.revision === "number"
                            ? saved.revision
                            : r.revision + 1,
                        updated_at: saved?.updated_at || new Date().toISOString(),
                      }
                    : r
                ),
              }
            : prev
      );
      setCellEdit(null);
      setPendingDashboardSync((n) => n + 1);
      setActionBanner({
        tone: "success",
        text: 'Saved. Every dashboard and export now shows the new value. Click "Confirm to All Dashboards" when you finish editing.',
      });
    } catch (err) {
      setActionBanner({ tone: "error", text: err instanceof Error ? err.message : "The change could not be saved." });
      void queryClient.invalidateQueries({ queryKey: recordsQueryKey });
      setCellEdit(null);
    } finally {
      cellLockRef.current = false;
      setCellBusy(null);
    }
  };

  const handleArchiveRestore = async (rec: RecordData) => {
    if (archiveLockRef.current) return;
    const confirmText = showArchived
      ? "Restore this row? It will be counted again and shown in the list."
      : `Remove this row from ${activeCategory.name}?\n\nIt will no longer be shown, counted or exported. If you remove the wrong row, tick "Show archived" and press Restore.`;
    if (!window.confirm(confirmText)) return;

    archiveLockRef.current = true;
    setActionBanner(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          category: activeCategory.id,
          cycle: rec.cycle_id,
          department: rec.department_id,
          values: rec.values,
          id: rec.id,
          revision: rec.revision,
          deleted: !showArchived,
          restore: showArchived,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setActionBanner({
          tone: "error",
          text: json.error || "Unable to update record status.",
        });
        return;
      }
      setDetailRecord(null);
      setActionBanner({
        tone: "success",
        text: showArchived ? "Row restored." : "Row removed. To bring it back, tick “Show archived” and press Restore.",
      });
      await Promise.all([loadCategoryData(), refreshWorkspace({ silent: true })]);
    } finally {
      archiveLockRef.current = false;
    }
  };

  const handlePreviewOrCommitImport = async (commit: boolean) => {
    if (!importFile || importLockRef.current || importBusy) return;
    importLockRef.current = true;
    setImportBusy(true);
    setImportError(null);
    try {
      const isWorkbook = importScope === "workbook";
      const buffered = await snapshotExcelFileAsBlob(importFile);
      const buildForm = () => {
        const body = new FormData();
        body.set(
          "operation",
          isWorkbook
            ? commit
              ? "commit-workbook"
              : "preview-workbook"
            : commit
            ? "commit"
            : "preview"
        );
        body.set("module", effectiveModuleCode);
        body.set("category", activeCategory.id);
        const targetImportCycle = formCycleId || activeCycleId || "";
        if (!targetImportCycle) {
          throw new Error("Select a Target Assessment Cycle before importing.");
        }
        body.set("cycle", targetImportCycle);
        body.set("department", member?.department_id || activeDepartmentId || "");
        body.set("file", buffered.blob, buffered.name);
        return body;
      };

      const res = await postFormDataWithRetry("/api/portal/workbook", buildForm, {
        timeoutMs: 60000,
        maxRetries: 1,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Workbook validation failed.");
      }

      if (commit) {
        setImportOpen(false);
        setImportPreview(null);
        setImportFile(null);
        const sheetSummary = Array.isArray(json.sheetBreakdown)
          ? ` across ${json.sheetBreakdown.length} sheet(s) (${json.sheetBreakdown
              .map((s: { sheetName: string; committed: number }) => `${s.sheetName}: ${s.committed}`)
              .join(", ")})`
          : ` into ${activeCategory.name}`;
        const skipped = Number(json.skippedDuplicates || 0);
        const cleaned = Number(json.cleanedDuplicates || 0);
        const dupParts = [
          skipped > 0 ? `${skipped} duplicate row(s) skipped` : "",
          cleaned > 0 ? `${cleaned} old duplicate(s) removed` : "",
        ]
          .filter(Boolean)
          .join(", ");
        const stageMeta = json.approvalStage
          ? approvalStageBadgeMeta(json.approvalStage)
          : null;
        setActionBanner({
          tone: "success",
          text: `Imported ${json.committed} verified record(s)${sheetSummary}${
            dupParts ? ` · ${dupParts}` : ""
          }.${stageMeta && json.approvalStage !== "approved" ? ` Routed to: ${stageMeta.label}.` : ""}`,
        });
        await Promise.all([
          loadCategoryData(),
          refreshWorkspace({ silent: true }),
          queryClient.invalidateQueries({ queryKey: ["portal", "pipeline"] }),
        ]);
      } else {
        setImportPreview(json);
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Failed to process Excel file."
      );
    } finally {
      importLockRef.current = false;
      setImportBusy(false);
    }
  };

  const handleExportTemplate = async () => {
    setActionBanner(null);
    if (!member) {
      setActionBanner({
        tone: "error",
        text: "Sign in to export authorized Excel templates.",
      });
      return;
    }
    setExportBusy(true);
    try {
      const isCoord = member.role === "coordinator" || member.role === "faculty";
      const body = new FormData();
      body.set("operation", "export");
      body.set("module", effectiveModuleCode);
      if (isCoord) {
        body.set("category", activeCategory.id);
      }
      if (activeCycleId) body.set("cycle", activeCycleId);
      if (activeDepartmentId) body.set("department", activeDepartmentId);

      const res = await fetch("/api/portal/workbook", { method: "POST", body });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Export denied or unavailable.");
      }
      const safeModSlug = (moduleMeta?.filename || `${effectiveModuleCode}.xlsx`).replace(
        /\.(xlsx|xls|xlsm)$/i,
        ""
      );
      const safeSheetSlug = activeCategory.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
      const effectiveDeptForName = member.department_id || activeDepartmentId;
      const deptPrefix = effectiveDeptForName
        ? departments.find((d) => d.id === effectiveDeptForName)?.code
        : "";
      const downloadFilename = isCoord
        ? `${deptPrefix ? `${deptPrefix}_` : ""}${safeSheetSlug}_Template.xlsx`
        : `${deptPrefix ? `${deptPrefix}_` : ""}${safeModSlug}.xlsx`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = downloadFilename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setActionBanner({
        tone: "success",
        text: isCoord
          ? `Downloaded blank template for "${activeCategory.name}" (${downloadFilename}).`
          : `Generated authorized exact-template export for "${effectiveModuleCode}" (${downloadFilename}).`,
      });
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Export failed.",
      });
    } finally {
      setExportBusy(false);
    }
  };

  const canExportData = role === "super_admin" || role === "coordinator";
  const handleExportData = async () => {
    setActionBanner(null);
    setExportBusy(true);
    try {
      const body = new FormData();
      body.set("operation", "export-data");
      body.set("module", effectiveModuleCode);
      if (activeCycleId) body.set("cycle", activeCycleId);
      if (activeDepartmentId) body.set("department", activeDepartmentId);
      const res = await fetch("/api/portal/workbook", { method: "POST", body });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "The data could not be downloaded.");
      }
      const name = await saveDownload(res, `${effectiveModuleCode}_Official_Data.xlsx`);
      const waiting = Number(res.headers.get("X-Rows-Waiting") || 0);
      setActionBanner({
        tone: "success",
        text: `Downloaded ${res.headers.get("X-Rows-Exported") || ""} row(s) of entered data (${name}).${
          waiting > 0 ? ` ${waiting} row(s) still waiting for approval or returned for correction are not included.` : ""
        }`,
      });
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "The data could not be downloaded.",
      });
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadResults = async () => {
    setActionBanner(null);
    setExportBusy(true);
    try {
      const name = await downloadModuleResults(effectiveModuleCode, activeCycleId);
      setActionBanner({ tone: "success", text: `Downloaded calculated results (${name}).` });
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "The results could not be downloaded.",
      });
    } finally {
      setExportBusy(false);
    }
  };

  const handleCategoryTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveCategoryId(moduleCategories[(idx + 1) % moduleCategories.length].id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveCategoryId(
        moduleCategories[(idx + moduleCategories.length - 1) % moduleCategories.length].id
      );
    }
  };

  const displayedFields = allTableFields.filter((f) => visibleKeys.includes(f.key));
  const hasExplicitSerialCol = displayedFields.some((f) =>
    /^(sl|sr|s)\.?\s*no\.?$/i.test(f.label.trim())
  );

  const duplicateCountInView = React.useMemo(() => {
    if (showArchived || records.length < 2) return 0;
    const seen = new Set<string>();
    let dups = 0;
    for (const r of records) {
      const sig = JSON.stringify(
        Object.keys(r.values || {})
          .sort()
          .map((k) => [k, String(r.values?.[k] ?? "").trim()])
          .filter((pair) => pair[1] !== "")
      );
      const scopeSig = `${r.cycle_id}::${r.department_id || "INST"}::${sig}`;
      if (seen.has(scopeSig)) dups++;
      else seen.add(scopeSig);
    }
    return dups;
  }, [records, showArchived]);

  const canCleanDuplicates =
    userCanWriteCategory &&
    ["super_admin", "dean", "department_admin"].includes(role || "") &&
    !showArchived &&
    duplicateCountInView > 0;

  const handleCleanDuplicates = async () => {
    if (dedupeLockRef.current || dedupeBusy || !activeCategory) return;
    dedupeLockRef.current = true;
    setDedupeBusy(true);
    setActionBanner(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "dedupe",
          module: effectiveModuleCode,
          category: activeCategory.id,
          cycle: activeCycleId || undefined,
          department: member?.department_id || activeDepartmentId || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Unable to remove duplicate rows.");
      }
      setActionBanner({
        tone: "success",
        text:
          Number(json.removed || 0) > 0
            ? `Removed ${json.removed} duplicate row(s) from ${activeCategory.name}.`
            : `No duplicate rows remained in ${activeCategory.name}.`,
      });
      await Promise.all([loadCategoryData(), refreshWorkspace({ silent: true })]);
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to clean duplicate rows.",
      });
    } finally {
      dedupeLockRef.current = false;
      setDedupeBusy(false);
    }
  };

  const renderCellDisplayValue = (
    field: Category["fields"][number],
    rec: RecordData
  ): string => {
    const raw = rec.values[field.key];
    const spec = activeCategory?.formulaSpecs?.find(
      (sp) => sp.fieldKey === field.key
    );
    if (raw !== undefined && raw !== null && raw !== "" && !spec?.correction) {
      if (
        typeof raw === "number" &&
        (field.isPercent || spec?.isPercent || (Boolean(field.computed || spec) && /%|percentage/i.test(field.label)))
      ) {
        return formatFormulaDisplayValue(raw, {
          isPercent: field.isPercent || spec?.isPercent,
          expression: spec?.expression,
          label: field.label,
        });
      }
      // saved dates (2025-02-15) read day/month/year: 15/02/2025
      return formatDateValue(raw);
    }
    if (field.computed && spec) {
      const val = SafeExcelEvaluator.rowColumnValue(spec, rec.values, field.key);
      if (val !== null && val !== undefined && val !== "") {
        return formatFormulaDisplayValue(val, {
          isPercent: field.isPercent || spec.isPercent,
          expression: spec.expression,
          label: field.label,
        });
      }
    }
    // Cell-level summary/dashboard formula resolution (e.g. TLR Dashboard C14..C33, OI Summary, etc.)
    if (moduleEval?.formulaResults?.length && activeCategory) {
      const colUpper = field.key.toUpperCase();
      const sheetMatches = moduleEval.formulaResults.filter(
        (fr) =>
          fr.categoryId === activeCategory.id &&
          fr.cell.replace(/[^A-Z]/gi, "").toUpperCase() === colUpper
      );
      let matchedFormula =
        typeof rec.source_row === "number"
          ? sheetMatches.find(
              (fr) => Number(fr.cell.replace(/[^0-9]/g, "")) === rec.source_row
            )
          : undefined;
      if (!matchedFormula) {
        const descB = String(rec.values.B ?? "").trim().toLowerCase();
        const descA = String(rec.values.A ?? "").trim().toLowerCase();
        matchedFormula = sheetMatches.find((fr) => {
          const fl = (fr.label || "").trim().toLowerCase();
          return Boolean(fl) && (fl === descB || fl === descA);
        });
      }
      if (
        matchedFormula &&
        matchedFormula.value !== null &&
        matchedFormula.value !== undefined &&
        matchedFormula.value !== ""
      ) {
        return matchedFormula.formattedValue;
      }
    }
    return "—";
  };

  const canUpdateModuleTemplate =
    sessionStatus === "authenticated" &&
    moduleMeta &&
    (role === "super_admin" ||
      (role === "department_admin" &&
        moduleMeta.departmentIds?.length === 1 &&
        moduleMeta.departmentIds[0] === member?.department_id));

  if (sessionStatus === "loading" || (isLoadingData && modules.length === 0) || Boolean(equivalentTargetModule)) {
    return (
      <div className="space-y-6 pb-12 nirf-view-fade">
        <NirfSkeleton className="h-36 w-full rounded-[var(--r-lg)]" />
        <NirfSkeleton className="h-14 w-full rounded-[var(--r-md)]" />
        <NirfSkeleton className="h-72 w-full rounded-[var(--r-md)]" />
      </div>
    );
  }

  if (!moduleMeta || !activeCategory) {
    const selectedDeptMeta = activeDepartmentId
      ? departments.find((d) => d.id === activeDepartmentId)
      : null;
    return (
      <div className="space-y-6 pb-12 nirf-view-fade">
        <div className="nirf-card border-border-strong p-8 sm:p-10 text-center space-y-4">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-border-strong bg-panel-2 text-accent-display mx-auto">
            <PortalIcon name="xl" />
          </div>
          <h1 className="font-display text-2xl font-semibold text-text-primary">
            {sessionStatus === "authenticated"
              ? selectedDeptMeta && (role === "super_admin" || role === "dean") && modules.length === 0
                ? `No Excel Modules in ${selectedDeptMeta.code}`
                : `Module “${effectiveModuleCode || "Workspace"}” Unavailable`
              : "Sign In to Access Uploaded Excel Modules"}
          </h1>
          <p className="text-sm text-text-muted max-w-lg mx-auto">
            {sessionStatus === "authenticated"
              ? member?.role === "department_admin" ||
                member?.role === "coordinator" ||
                member?.role === "faculty"
                ? "This Excel module has not been allocated to your department by Super Admin."
                : selectedDeptMeta && modules.length === 0
                ? `${selectedDeptMeta.code} (${selectedDeptMeta.name}) does not have any Excel modules allocated yet. Switch departments or upload/allocate an Excel module from the ${role === "dean" ? "Dean" : "Super Admin"} Dashboard.`
                : "This workbook code is not in the currently selected department filter. Switch back to All Departments or choose one of this department’s modules below."
              : "Sign in via your role portal to load Admin-uploaded Excel modules and dashboards."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {sessionStatus === "authenticated" ? (
              <Link
                href={
                  member?.role === "department_admin"
                    ? "/department-admin"
                    : member?.role === "coordinator"
                    ? "/coordinator"
                    : member?.role === "faculty"
                    ? "/faculty"
                    : member?.role === "dean"
                    ? "/dean"
                    : "/super-admin"
                }
                className="nirf-btn nirf-btn-primary text-xs"
              >
                <PortalIcon name="shield" />
                <span>
                  {member?.role === "coordinator"
                    ? "Back to Coordinator Space"
                    : member?.role === "faculty"
                    ? "Back to Faculty Space"
                    : member?.role === "department_admin"
                    ? "Back to Department Dashboard"
                    : "Go to Admin Dashboard"}
                </span>
              </Link>
            ) : (
              <Link href="/auth/login" className="nirf-btn nirf-btn-primary text-xs">
                <PortalIcon name="lock" />
                <span>Portal Sign In</span>
              </Link>
            )}
            <Link href="/analytics" className="nirf-btn nirf-btn-secondary text-xs">
              <span>View Analytics</span>
            </Link>
          </div>
          {sessionStatus === "authenticated" &&
            (member?.role === "coordinator" ||
              member?.role === "faculty" ||
              member?.role === "department_admin") &&
            modules.length > 0 && (
              <div className="pt-4 border-t border-border max-w-xl mx-auto space-y-2">
                <p className="text-xs font-semibold text-text-muted">
                  Open an Excel module assigned to your department:
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {modules.slice(0, 6).map((m) => (
                    <Link
                      key={m.code}
                      href={`/workbooks/${encodeURIComponent(m.code)}`}
                      className="px-2.5 py-1 rounded-full border border-border bg-panel-2 hover:border-border-strong text-xs font-mono font-bold text-accent-text"
                    >
                      {m.code}
                    </Link>
                  ))}
                </div>
              </div>
            )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      {/* Module Header */}
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
        <div className="space-y-2 min-w-0 flex-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold px-3 py-1 rounded-full bg-badge-bg text-badge-fg">
              MODULE {moduleMeta.code}
            </span>
            <span className="text-xs font-semibold text-accent-text tabular-nums">
              {moduleMeta.weight > 0 ? `Weightage: ${moduleMeta.weight}% · ` : ""}
              {role === "faculty"
                ? `${moduleCategories.filter(isUnlocked).length} Sheet${moduleCategories.filter(isUnlocked).length === 1 ? "" : "s"} to Fill`
                : role === "coordinator"
                ? `${moduleCategories.length} Assigned Worksheet${moduleCategories.length === 1 ? "" : "s"}`
                : `${moduleCategories.length} Worksheet${moduleCategories.length === 1 ? "" : "s"}`}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            {moduleMeta.name}
          </h1>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 shrink-0 [&>button]:w-full [&>button]:whitespace-nowrap">
          <DashboardManualButton manualKey="workbook" />

          <button
            type="button"
            disabled={exportBusy}
            onClick={() => void (viewsResultsOnly ? handleDownloadResults() : handleExportTemplate())}
            className="nirf-btn nirf-btn-secondary text-xs"
          >
            <PortalIcon name="dl" />
            <span>
              {exportBusy
                ? "Generating..."
                : viewsResultsOnly
                ? "Download Results (.xlsx)"
                : member?.role === "coordinator" || member?.role === "faculty"
                ? "Download Sheet Template"
                : "Export Original Template"}
            </span>
          </button>

          {canExportData && (
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExportData()}
              className="nirf-btn nirf-btn-secondary text-xs"
              title="Excel file with the data entered in this module"
            >
              <PortalIcon name="dl" />
              <span>{exportBusy ? "Generating..." : "Export Official Data"}</span>
            </button>
          )}

          {canUpdateModuleTemplate && moduleMeta && (
            <button
              type="button"
              onClick={() =>
                setUpdateTemplateTarget({
                  code: moduleMeta.code,
                  name: moduleMeta.name,
                  filename: moduleMeta.filename,
                  weight: moduleMeta.weight,
                  departmentIds: moduleMeta.departmentIds,
                })
              }
              className="nirf-btn nirf-btn-secondary text-xs"
            >
              <PortalIcon name="xl" />
              <span>Update Template</span>
            </button>
          )}

          {userCanWriteAnyInModule && !viewsResultsOnly && (
            <button
              type="button"
              onClick={() => {
                setImportScope("workbook");
                setFormCycleId(activeCycleId || cycles[0]?.id || "");
                setImportError(null);
                setImportPreview(null);
                setImportOpen(true);
              }}
              className="nirf-btn nirf-btn-secondary text-xs"
            >
              <PortalIcon name="xl" />
              <span>Import Workbook (.xlsx)</span>
            </button>
          )}

          {userCanWriteCategory && (
            <>
              <button
                type="button"
                onClick={() => {
                  setImportScope("category");
                  setFormCycleId(activeCycleId || cycles[0]?.id || "");
                  setImportError(null);
                  setImportPreview(null);
                  setImportOpen(true);
                }}
                className="nirf-btn nirf-btn-secondary text-xs"
              >
                <PortalIcon name="grid" />
                <span>Import Sheet XLSX</span>
              </button>
              {officialInputs.length === 0 && (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="nirf-btn nirf-btn-primary text-xs"
                >
                  <PortalIcon name="doc" />
                  <span>Add Record</span>
                </button>
              )}
            </>
          )}

          {canRaiseQueries && activeCategory && isWritableWorksheetCategory(activeCategory) && (
            <button
              type="button"
              onClick={() =>
                setRaiseQueryTarget({
                  category: activeCategory,
                  record: null,
                })
              }
              className="nirf-btn nirf-btn-secondary text-xs"
            >
              <PortalIcon name="shield" />
              <span>Raise Sheet Query</span>
            </button>
          )}
        </div>
      </div>

      {/* Role-Specific Notices */}
      {isDean && (
        <div
          role="status"
          className="nirf-card p-3.5 bg-semantic-info-bg border-semantic-info-border flex items-center justify-between gap-3 text-xs text-semantic-info"
        >
          <span className="font-semibold inline-flex items-center gap-2">
            <PortalIcon name="cap" />
            <span>
              Dean Institutional All-Departments Access: Full view, editing, and XLSX import/export enabled across every department.
            </span>
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-panel-2 border border-semantic-info-border font-bold shrink-0">
            All Departments
          </span>
        </div>
      )}

      {actionBanner && (
        <div
          role={actionBanner.tone === "error" ? "alert" : "status"}
          className={`nirf-card p-4 text-xs font-semibold flex items-center justify-between gap-3 ${
            actionBanner.tone === "success"
              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
          }`}
        >
          <div className="flex items-center gap-2">
            <PortalIcon name={actionBanner.tone === "success" ? "check" : "shield"} />
            <span>{actionBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            aria-label="Dismiss notification"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-[var(--r-sm)] hover:bg-row-hover"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      )}

      {/* Worksheet Category Tabs with Sliding Lime Underline */}
      <div className="nirf-card px-3 pt-2">
        {onlyChosenSheet && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 text-xs">
            <label className="flex flex-wrap items-center gap-2 text-text-muted">
              <span>
                Showing only <strong className="text-text-primary">{activeCategory.name}</strong> from{" "}
                {effectiveModuleCode} · Change sheet:
              </span>
              <select
                value={activeCategory.id}
                onChange={(e) => selectSheet(e.target.value)}
                aria-label={`Choose a sheet in ${effectiveModuleCode}`}
                className="nirf-input min-h-[32px] py-1 text-xs font-semibold w-auto"
              >
                {moduleCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <Link
              href={`/workbooks/${encodeURIComponent(effectiveModuleCode)}?category=${encodeURIComponent(activeCategory.id)}`}
              className="font-bold text-accent-text hover:underline"
            >
              Show all sheets in {effectiveModuleCode}
            </Link>
          </div>
        )}
        <div
          role="tablist"
          aria-label={`${effectiveModuleCode} source categories`}
          className="flex items-center gap-1 overflow-x-auto"
        >
          {(onlyChosenSheet
            ? moduleCategories.filter((c) => c.id === activeCategory.id)
            : moduleCategories
          ).map((cat) => {
            const idx = moduleCategories.indexOf(cat);
            const active = cat.id === activeCategory.id;
            const isWritable = isWritableWorksheetCategory(cat);
            const catStatus = getCategoryUpdateStatus(cat, countsByCategory);
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => selectSheet(cat.id)}
                onKeyDown={(e) => handleCategoryTabKeyDown(e, idx)}
                className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold whitespace-nowrap flex items-center gap-2 border-b-2 transition-colors ${
                  active
                    ? "border-accent text-accent-text"
                    : "border-transparent text-text-muted hover:text-text-primary"
                }`}
              >
                <span>{cat.name}</span>
                {isWritable && member ? (
                  <span
                    className={`text-[11px] font-mono px-1.5 py-0.5 rounded border tabular-nums ${updatePillClass(
                      catStatus.state
                    )}`}
                    title={
                      catStatus.missingSheets?.length
                        ? `Still empty: ${catStatus.missingSheets.join(", ")}`
                        : catStatus.missingSheets
                        ? "Calculated by the portal"
                        : `${catStatus.label} (${catStatus.recordCount} records)`
                    }
                  >
                    {updateStatusText(catStatus)}
                  </span>
                ) : (
                  <span
                    className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                      active
                        ? "bg-badge-bg text-badge-fg"
                        : "bg-panel-2 border border-border text-text-muted"
                    }`}
                  >
                    {cat.view === "guidance"
                      ? "Guide"
                      : cat.view === "analytics"
                      ? "Metrics"
                      : `${cat.fields.filter((f) => !f.computed).length} cols`}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <CalculationSheetNotice
        category={activeCategory}
        categories={moduleCategories}
        onOpen={setActiveCategoryId}
      />

      {/* Category Overview & Scope Header */}
      <div className="nirf-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-semibold text-text-primary">
              {activeCategory.name}
            </h2>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-panel-2 text-accent-text border border-border-strong">
              {activeCategory.view === "guidance"
                ? "Source Guidance"
                : activeCategory.view === "analytics"
                ? "Read-Only Analytical Summary"
                : "Structured Records & Analytics"}
            </span>
            <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-bg-2 border border-border text-text-muted">
              {activeCategory.scope}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-text-muted">
            {activeCategory.description}
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs shrink-0 tabular-nums">
          <div className="text-right">
            <p className="font-bold text-text-primary text-sm">
              {activeCategory.fields.length} Source Fields
            </p>
            <p className="text-text-muted">
              {activeCategory.formulaCount} Registered Formulas · Cap {activeCategory.capacity} rows
            </p>
          </div>
        </div>
      </div>

      {/* VIEW 1: GUIDANCE */}
      {activeCategory.view === "guidance" && (
        <div className="nirf-card p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-[var(--r-md)] bg-panel-2 border border-border-strong text-accent-display flex items-center justify-center shrink-0 text-xl">
              <PortalIcon name="doc" />
            </div>
            <div>
              <h3 className="font-display text-lg font-semibold text-text-primary">
                Source Guidance &amp; Ownership Rules ({effectiveModuleCode})
              </h3>
              <p className="text-xs sm:text-sm text-text-muted mt-1 leading-relaxed">
                This Read Me worksheet establishes data collection boundaries for{" "}
                <strong className="text-text-primary">{moduleMeta.name}</strong>. Select an input category below to view exact fields, add/edit records directly via structured forms, or upload an original-format XLSX file. Calculated spreadsheet cells remain read-only.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
            {moduleCategories
              .filter((c) => c.id !== activeCategory.id)
              .map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => selectSheet(cat.id)}
                  className="nirf-card nirf-card-interactive bg-panel-2 p-4 text-left flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-mono text-xs font-bold text-accent-text">
                        {cat.dimension}
                      </span>
                      <span className="text-text-muted">
                        <PortalIcon name="chev" />
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-text-primary">
                      {cat.name}
                    </h4>
                    <p className="text-xs text-text-muted mt-1 line-clamp-2">
                      {cat.description}
                    </p>
                  </div>
                  <div className="pt-3 mt-3 border-t border-border flex items-center justify-between text-xs text-text-muted font-semibold">
                    <span>
                      {cat.view === "analytics"
                        ? "Calculated Metrics"
                        : `${cat.fields.filter((f) => !f.computed).length} Input Fields`}
                    </span>
                    <span className="font-mono text-accent-text">Open →</span>
                  </div>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* VIEW 2: ANALYTICS / SUMMARY SHEETS */}
      {activeCategory.view === "analytics" && (
        <div className="space-y-6">
          {activeCategory.id === "pr-pr-summary" && (
            <div className="nirf-card p-4 bg-semantic-warning-bg border-semantic-warning-border text-xs text-semantic-warning flex items-start gap-2.5">
              <span className="text-base shrink-0 mt-0.5">
                <PortalIcon name="shield" />
              </span>
              <p className="text-text-primary">
                <strong>Important Notice:</strong> PR Summary tracks internal stakeholder contact coverage and survey readiness only. Official NIRF Perception marks are external national survey metrics and are never fabricated here.
              </p>
            </div>
          )}

          <div className="nirf-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-semibold text-text-primary">
                  Analytical Calculation Status
                </h3>
                <p className="text-xs text-text-muted">
                  Live backend formula evaluations and aggregate totals from committed database inputs.
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full border text-xs font-bold self-start ${
                  moduleEval && moduleEval.calculatedCount > 0
                    ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                    : "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning"
                }`}
              >
                {moduleEval && moduleEval.calculatedCount > 0
                  ? `${moduleEval.calculatedCount} Formula${moduleEval.calculatedCount === 1 ? "" : "s"} Calculated`
                  : "Calculation Pending Verified Inputs"}
              </span>
            </div>

            {moduleEval && (
              <LiveFormulaPanel
                reports={[moduleEval]}
                title="Live Evaluated Excel Formulas & Rollups"
                subtitle="Automatically recalculated whenever records or Excel templates are updated"
              />
            )}

            {sheetFormulas.length > 0 && (
              <div className="table-scroll rounded-[var(--r-md)] border border-border">
                <table className="nirf-table">
                  <thead>
                    <tr>
                      <th>Cell</th>
                      <th>Original Formula Expression</th>
                      <th>Evaluation State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheetFormulas.map((sf) => (
                      <tr key={sf.cell}>
                        <td className="font-mono font-bold text-accent-text">
                          {sf.cell}
                        </td>
                        <td className="font-mono text-text-muted">
                          ={sf.normalizedExpression}
                        </td>
                        <td>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border ${
                              sf.status === "PENDING_CORRECTION"
                                ? "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                                : "bg-panel-2 border-border text-text-muted"
                            }`}
                          >
                            {sf.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 3: RECORDS & MIXED CATEGORIES */}
      {(activeCategory.view === "records" || activeCategory.view === "mixed") && (
        <div className="space-y-6">
          {isCalculated && member && (userCanAccessRecords || viewsResultsOnly) && (
            <CalculatedResultsCard
              sheetName={activeCategory.name}
              results={(moduleEval?.formulaResults || []).filter((fr) => fr.categoryId === activeCategory.id)}
              missingSheets={getCategoryUpdateStatus(activeCategory, countsByCategory).missingSheets || []}
              loading={moduleEvalQuery.isPending}
              failed={moduleEvalQuery.isError}
              showFormulas={role !== "faculty"}
              action={
                !showRecordsTable && !viewsResultsOnly && !loadingRecords ? (
                  <button
                    type="button"
                    onClick={() => setShowArchived(true)}
                    className="text-xs font-bold text-accent-text hover:underline"
                  >
                    Show archived entries
                  </button>
                ) : undefined
              }
            />
          )}

          {isCalculated && officialInputs.length > 0 && (
            <OfficialScoresCard
              key={`${activeCategory.id}:${activeCycleId || ""}:${moduleEvalQuery.data?.officialDepartment || ""}`}
              inputs={officialInputs}
              cycleId={activeCycleId || ""}
              departmentId={moduleEvalQuery.data?.officialDepartment || null}
              onSaved={async () => {
                await Promise.all([
                  loadCategoryData(),
                  refreshWorkspace({ silent: true }),
                  queryClient.invalidateQueries({ queryKey: ["portal", "pipeline"] }),
                ]);
              }}
            />
          )}

          {/* KPI Summary Strip */}
          {!isCalculated && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="nirf-card border-border-strong bg-panel-2 p-5">
              <p className="text-xs font-bold text-accent-text uppercase">
                Records in Active Scope
              </p>
              <p className="font-display text-3xl font-bold text-accent-display mt-2 tabular-nums">
                {sessionStatus === "authenticated" && userCanAccessRecords
                  ? totalRecords.toLocaleString()
                  : "—"}
              </p>
              <p className="text-xs text-text-muted mt-1">
                {sessionStatus === "authenticated"
                  ? showArchived
                    ? "Archived rows matching filter"
                    : "Committed database records"
                  : "Sign in to load authorized counts"}
              </p>
            </div>

            <div className="nirf-card p-5">
              <p className="text-xs font-bold text-text-muted uppercase">
                Source Input Columns
              </p>
              <p className="font-display text-3xl font-bold text-text-primary mt-2 tabular-nums">
                {inputFields.length}
                <span className="text-xs font-sans font-semibold text-text-muted ml-1.5">
                  / {activeCategory.fields.length} total fields
                </span>
              </p>
              <p className="text-xs text-text-muted mt-1">
                Calculated fields locked read-only
              </p>
            </div>

            <div className="nirf-card p-5">
              <p className="text-xs font-bold text-text-muted uppercase">
                Category Calculation Status
              </p>
              <p className="font-display text-xl font-bold text-text-primary mt-2">
                {computedFields.length > 0 || activeCategory.formulaCount > 0
                  ? `${moduleEval?.calculatedCount ?? 0} Live / ${activeCategory.formulaCount} Formulas`
                  : "Direct Record Table"}
              </p>
              <p className="text-xs text-text-muted mt-1">
                {computedFields.length > 0 || activeCategory.formulaCount > 0
                  ? "Computed columns update automatically from saved rows"
                  : "Record totals computed via SQL aggregates"}
              </p>
            </div>
          </div>
          )}

          {!isCalculated &&
            moduleEval &&
            (moduleEval.formulaResults.some((fr) => fr.categoryId === activeCategory.id) ||
              moduleEval.sheetRollups.some((sr) => sr.categoryId === activeCategory.id)) && (
              <LiveFormulaPanel
                reports={[
                  {
                    ...moduleEval,
                    formulaResults: moduleEval.formulaResults.filter(
                      (fr) => fr.categoryId === activeCategory.id
                    ),
                    sheetRollups: moduleEval.sheetRollups.filter(
                      (sr) => sr.categoryId === activeCategory.id
                    ),
                  },
                ]}
                compact
                title={`${activeCategory.name} · Live Excel Formula & Rollup Summary`}
              />
            )}

          {/* Distribution Visualization Card */}
          {groupField && !isCalculated && (
            <div className="nirf-card p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-text-primary">
                    Record Breakdown by {groupField.label}
                  </h3>
                  <p className="text-xs text-text-muted">
                    Actual record counts in current authorized scope (not official NIRF scores).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDistTable(!showDistTable)}
                  className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs self-start"
                >
                  <PortalIcon name={showDistTable ? "chart" : "grid"} />
                  <span>{showDistTable ? "Chart View" : "Accessible Table"}</span>
                </button>
              </div>

              {sessionStatus !== "authenticated" || !userCanAccessRecords ? (
                <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted space-y-2">
                  <span className="text-2xl text-accent-display inline-flex">
                    <PortalIcon name="chart" />
                  </span>
                  <p>
                    Sign in with an authorized account to render category distribution analytics.
                  </p>
                </div>
              ) : distribution.length === 0 ? (
                <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
                  No imported or entered records yet for this filter scope. Import XLSX or add a record to visualize distributions.
                </div>
              ) : showDistTable ? (
                <div className="table-scroll rounded-[var(--r-md)] border border-border">
                  <table className="nirf-table">
                    <thead>
                      <tr>
                        <th>{groupField.label}</th>
                        <th>Record Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {distribution.map((d) => (
                        <tr key={d.label}>
                          <td className="font-semibold">{d.label}</td>
                          <td className="tabular-nums">{d.records}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="h-60 w-full">
                  <LazyBarChart
                    data={distribution}
                    xKey="label"
                    yKey="records"
                    seriesName="Records"
                    tokens={{
                      ...chartTokens,
                      colors: [chartTokens.colors[1], ...chartTokens.colors],
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Records Table Card */}
          {showRecordsTable && (
          <div className="nirf-card p-6 space-y-4">
            {isCalculated && (
              <div>
                <h3 className="font-display text-base font-semibold text-text-primary">Entries typed into this sheet</h3>
                <p className="text-xs text-text-muted">Only for official NIRF scores that were verified centrally.</p>
              </div>
            )}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  aria-label="Search category records"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Search records..."
                  className="nirf-input min-h-[38px] w-60 text-xs"
                />

                <label className="flex items-center gap-1.5 text-xs font-semibold text-text-muted cursor-pointer px-2 min-h-[38px]">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => {
                      setShowArchived(e.target.checked);
                      setPage(0);
                    }}
                    className="accent-accent"
                  />
                  <span>Show archived</span>
                </label>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowColPicker(!showColPicker)}
                    aria-expanded={showColPicker}
                    className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs"
                  >
                    <PortalIcon name="gear" />
                    <span>Columns ({displayedFields.length})</span>
                  </button>

                  {showColPicker && (
                    <div className="absolute left-0 mt-2 w-64 rounded-[var(--r-md)] border border-border-strong bg-panel p-3 shadow-donezo z-40 max-h-72 overflow-y-auto space-y-1.5">
                      <div className="flex items-center justify-between pb-1 border-b border-border">
                        <p className="text-xs font-bold text-text-primary">
                          Visible Summary Columns
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowColPicker(false)}
                          className="text-xs text-accent-text hover:underline"
                        >
                          Done
                        </button>
                      </div>
                      {allTableFields.map((f) => (
                        <label
                          key={f.key}
                          className="flex items-center gap-2 text-xs cursor-pointer py-0.5 text-text-primary"
                        >
                          <input
                            type="checkbox"
                            checked={visibleKeys.includes(f.key)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setVisibleKeys((prev) => [...prev, f.key]);
                              } else if (visibleKeys.length > 1) {
                                setVisibleKeys((prev) =>
                                  prev.filter((k) => k !== f.key)
                                );
                              }
                            }}
                          />
                          <span className="truncate">
                            {f.label}
                            {f.computed ? " (fx)" : ""}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
                {canCleanDuplicates && (
                  <button
                    type="button"
                    disabled={dedupeBusy}
                    onClick={() => void handleCleanDuplicates()}
                    className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs text-semantic-warning border-semantic-warning-border"
                  >
                    <PortalIcon name="shield" />
                    <span>
                      {dedupeBusy
                        ? "Cleaning..."
                        : `Remove ${duplicateCountInView} Duplicate${duplicateCountInView === 1 ? "" : "s"}`}
                    </span>
                  </button>
                )}

                {userCanWriteCategory && officialInputs.length === 0 && (
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="nirf-btn nirf-btn-primary min-h-[38px] px-4 text-xs"
                  >
                    <PortalIcon name="doc" />
                    <span>Add Record</span>
                  </button>
                )}
              </div>
            </div>

            {focusedQuery && focusedQuery.status !== "closed" && (
              <div
                role="status"
                className="p-4 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-semantic-warning">
                      Query from {focusedQuery.created_by_name} ({reviewerRoleLabel(focusedQuery.created_by_role)})
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${queryStatusMeta(focusedQuery.status).badgeClass}`}
                    >
                      {queryStatusMeta(focusedQuery.status).label}
                    </span>
                    {focusedQuery.field_label && (
                      <span className="px-2 py-0.5 rounded border border-semantic-warning-border bg-panel text-text-primary font-semibold">
                        Column: {focusedQuery.field_label}
                      </span>
                    )}
                  </div>
                  {focusedQuery.record_id && (
                    <button
                      type="button"
                      onClick={() => {
                        setLocateRecordId(focusedQuery.record_id || "");
                        setHighlightedRecordId(focusedQuery.record_id || "");
                        setHighlightedFieldKey(focusedQuery.field_key || "");
                        lastScrolledRecordRef.current = "";
                        const el = document.querySelector(`[data-record-id="${focusedQuery.record_id}"]`);
                        el?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                      className="nirf-btn nirf-btn-secondary min-h-[30px] px-2.5 text-xs"
                    >
                      Jump to Highlighted Row
                    </button>
                  )}
                </div>

                <p className="text-text-primary font-semibold">{focusedQuery.message}</p>
                {focusedQuery.row_summary && (
                  <p className="text-[11px] text-text-muted">Target Row: {focusedQuery.row_summary}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {focusedQuery.status === "open" && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={activeQueryReply}
                        onChange={(e) => setActiveQueryReply(e.target.value)}
                        placeholder="Optional reply (e.g., Corrected spelling)..."
                        className="nirf-input min-h-[32px] w-64 text-xs bg-panel"
                      />
                      <button
                        type="button"
                        disabled={queryActionBusy === focusedQuery.id}
                        onClick={() => void handleBannerQueryAction(focusedQuery, "resolve")}
                        className="nirf-btn nirf-btn-primary min-h-[34px] px-3 text-xs"
                      >
                        {queryActionBusy === focusedQuery.id ? "Saving..." : "Mark Query Fixed"}
                      </button>
                    </div>
                  )}

                  {canRaiseQueries && (
                    <div className="flex flex-wrap items-center gap-2 ml-auto">
                      <button
                        type="button"
                        disabled={queryActionBusy === focusedQuery.id}
                        onClick={() => void handleBannerQueryAction(focusedQuery, "close")}
                        className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs text-semantic-success border-semantic-success-border"
                      >
                        Verify &amp; Close
                      </button>
                      {focusedQuery.status === "resolved" && (
                        <button
                          type="button"
                          disabled={queryActionBusy === focusedQuery.id}
                          onClick={() => void handleBannerQueryAction(focusedQuery, "reopen")}
                          className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs"
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {pendingDashboardSync > 0 && (
              <div
                role="status"
                className="p-3.5 rounded-[var(--r-sm)] border border-semantic-success-border bg-semantic-success-bg text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2 text-semantic-success font-semibold">
                  <PortalIcon name="check" />
                  <span>
                    {pendingDashboardSync} cell edit{pendingDashboardSync === 1 ? "" : "s"} saved. Screen auto-refresh is paused while you edit — click Confirm when complete to update all dashboards, charts, and formulas.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => void handleConfirmDashboardSync()}
                  className="nirf-btn nirf-btn-primary min-h-[36px] px-4 text-xs shrink-0"
                >
                  <PortalIcon name="check" />
                  <span>{syncBusy ? "Confirming..." : "Confirm to All Dashboards"}</span>
                </button>
              </div>
            )}

            {recordsError && (
              <div
                role="alert"
                className="p-3 rounded-[var(--r-sm)] border border-semantic-error-border bg-semantic-error-bg text-semantic-error text-xs font-semibold flex items-center gap-2"
              >
                <PortalIcon name="shield" />
                <span>{recordsError}</span>
              </div>
            )}

            {sessionStatus !== "authenticated" ? (
              <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center space-y-3">
                <span className="text-2xl text-accent-display inline-flex">
                  <PortalIcon name="lock" />
                </span>
                <div className="space-y-1">
                  <h4 className="font-display text-base font-semibold text-text-primary">
                    Authorized Session Required
                  </h4>
                  <p className="text-xs text-text-muted max-w-md mx-auto">
                    {backendConfigured
                      ? "Sign in through your institutional role portal to view, import, add, or update database records."
                      : "Supabase backend credentials are not configured yet. Connect your project and sign in to view or import records."}
                  </p>
                </div>
                <Link
                  href="/auth/login"
                  className="nirf-btn nirf-btn-primary text-xs"
                >
                  <span>Go to Role Login</span>
                  <PortalIcon name="arrow" />
                </Link>
              </div>
            ) : !userCanAccessRecords ? (
              <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
                Your active role or department category assignment does not grant read access to this category.
              </div>
            ) : loadingRecords ? (
              <div className="space-y-2 py-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <NirfSkeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            ) : records.length === 0 ? (
              <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center space-y-2">
                <p className="font-display text-base font-semibold text-text-primary">
                  {searchQuery ? "No Matching Records" : "No Records Imported or Added Yet"}
                </p>
                <p className="text-xs text-text-muted max-w-md mx-auto">
                  {searchQuery
                    ? "Try clearing search terms or changing filters."
                    : "Empty means no records have been imported or created for this scope yet. Use Import XLSX or Add Record to begin."}
                </p>
              </div>
            ) : (
              <>
                {/* Desktop / Tablet Table */}
                <div className="hidden md:block table-scroll rounded-[var(--r-md)] border border-border">
                  <table className="nirf-table">
                    <thead>
                      <tr>
                        {!hasExplicitSerialCol && <th>Sl. No.</th>}
                        {displayedFields.map((f) => (
                          <th key={f.key}>{f.label}</th>
                        ))}
                        <th>Updated</th>
                        <th className="text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRecords.map((rec, rowIdx) => {
                        const rowQueries = queriesByRecordId.get(rec.id) || [];
                        const openRowQueries = rowQueries.filter((q) => q.status === "open");
                        const resolvedRowQueries = rowQueries.filter((q) => q.status === "resolved");
                        const isHighlightedRow = highlightedRecordId === rec.id;
                        return (
                        <tr
                          key={rec.id}
                          data-record-id={rec.id}
                          className={
                            isHighlightedRow
                              ? "bg-semantic-warning-bg ring-2 ring-inset ring-amber-500"
                              : openRowQueries.length > 0
                              ? "bg-semantic-warning-bg/35"
                              : undefined
                          }
                        >
                          {!hasExplicitSerialCol && (
                            <td className="font-mono font-bold text-text-muted tabular-nums whitespace-nowrap">
                              {page * pageSize + rowIdx + 1}
                            </td>
                          )}
                          {displayedFields.map((f) => {
                            const cellText = renderCellDisplayValue(f, rec);
                            const editable = canEditCells && !f.computed;
                            const isEditing = cellEdit?.recId === rec.id && cellEdit.key === f.key;
                            const isSaving = cellBusy === `${rec.id}:${f.key}`;
                            const isFlaggedField =
                              (isHighlightedRow && highlightedFieldKey === f.key) ||
                              openRowQueries.some((q) => q.field_key === f.key);
                            if (isEditing) {
                              const inputType =
                                f.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(cellEdit.value || "2000-01-01")
                                  ? "date"
                                  : "text";
                              return (
                                <td key={f.key} className="p-1 min-w-[160px]">
                                  {f.options?.length ? (
                                    <select
                                      autoFocus
                                      aria-label={`Edit ${f.label}`}
                                      className="nirf-input w-full text-xs"
                                      value={cellEdit.value}
                                      disabled={isSaving}
                                      onChange={(e) => setCellEdit({ ...cellEdit, value: e.target.value })}
                                      onBlur={() => void commitCellEdit()}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") void commitCellEdit();
                                        if (e.key === "Escape") setCellEdit(null);
                                      }}
                                    >
                                      <option value="">—</option>
                                      {f.options.map((o) => (
                                        <option key={o} value={o}>
                                          {o}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      autoFocus
                                      type={inputType}
                                      aria-label={`Edit ${f.label}`}
                                      className="nirf-input w-full text-xs"
                                      value={cellEdit.value}
                                      disabled={isSaving}
                                      onChange={(e) => setCellEdit({ ...cellEdit, value: e.target.value })}
                                      onBlur={() => void commitCellEdit()}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") void commitCellEdit();
                                        if (e.key === "Escape") setCellEdit(null);
                                      }}
                                    />
                                  )}
                                </td>
                              );
                            }
                            return (
                              <td
                                key={f.key}
                                title={
                                  isFlaggedField
                                    ? `Flagged in query${editable ? " — click to fix" : ""}`
                                    : editable
                                    ? `${cellText || "(empty)"} — click to edit`
                                    : cellText
                                }
                                onClick={editable ? () => startCellEdit(rec, f) : undefined}
                                onKeyDown={
                                  editable
                                    ? (e) => {
                                        if (e.key === "Enter" || e.key === "F2") startCellEdit(rec, f);
                                      }
                                    : undefined
                                }
                                tabIndex={editable ? 0 : undefined}
                                data-editable={editable ? "true" : undefined}
                                className={`font-medium max-w-[260px] truncate ${
                                  f.computed ? "font-mono text-accent-text" : "text-text-primary"
                                } ${
                                  isFlaggedField
                                    ? "bg-amber-500/20 outline outline-2 outline-amber-500 font-bold"
                                    : ""
                                } ${editable ? "cursor-text hover:bg-panel-2 hover:outline hover:outline-1 hover:outline-border" : ""}`}
                              >
                                {cellText}
                              </td>
                            );
                          })}
                          <td className="text-text-muted tabular-nums whitespace-nowrap">
                            {formatDate(rec.updated_at)}
                          </td>
                          <td className="text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {rec.approval_stage && rec.approval_stage !== "approved" && (() => {
                                const stageBadge = approvalStageBadgeMeta(rec.approval_stage);
                                return (
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${stageBadge.toneClass}`}
                                    title={
                                      isReturnedStage(rec.approval_stage) && rec.rejection_reason
                                        ? `${stageBadge.label}: ${rec.rejection_reason}`
                                        : stageBadge.label
                                    }
                                  >
                                    {stageBadge.shortLabel}
                                  </span>
                                );
                              })()}
                              {openRowQueries.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setDetailRecord(rec)}
                                  className="px-2 py-0.5 rounded-full text-[11px] font-bold border bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning"
                                  title={openRowQueries[0].message}
                                >
                                  {openRowQueries.length} Query
                                </button>
                              )}
                              {openRowQueries.length === 0 && resolvedRowQueries.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setDetailRecord(rec)}
                                  className="px-2 py-0.5 rounded-full text-[11px] font-bold border bg-semantic-info-bg border-semantic-info-border text-semantic-info"
                                  title={resolvedRowQueries[0].coordinator_reply || "Fixed by coordinator"}
                                >
                                  Fixed
                                </button>
                              )}
                              {canRaiseQueries && !showArchived && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRaiseQueryTarget({
                                      category: activeCategory,
                                      record: rec,
                                    })
                                  }
                                  className="nirf-btn nirf-btn-secondary min-h-[32px] px-2.5 text-xs"
                                  title="Send mistake / correction query to Coordinator"
                                >
                                  <span>Query</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDetailRecord(rec)}
                                className="nirf-btn nirf-btn-ghost min-h-[36px] px-2.5 text-xs text-accent-text"
                              >
                                <PortalIcon name="eye" />
                                <span>Details</span>
                              </button>
                              {userCanWriteCategory && (
                                <button
                                  type="button"
                                  onClick={() => void handleArchiveRestore(rec)}
                                  className={`nirf-btn nirf-btn-ghost min-h-[36px] px-2.5 text-xs ${
                                    showArchived ? "text-accent-text" : "text-semantic-error"
                                  }`}
                                  title={showArchived ? "Bring this row back" : "Remove this wrongly entered row"}
                                >
                                  <span>{showArchived ? "Restore" : "Remove"}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card Layout (<768px) */}
                <div className="md:hidden space-y-3">
                  {visibleRecords.map((rec, rowIdx) => (
                    <div
                      key={rec.id}
                      className="rounded-[var(--r-sm)] border border-border bg-panel-2 p-4 space-y-2 text-xs"
                    >
                      {!hasExplicitSerialCol && (
                        <div className="flex justify-between gap-3">
                          <span className="text-text-muted">Sl. No.</span>
                          <span className="font-mono font-bold text-accent-text tabular-nums">
                            {page * pageSize + rowIdx + 1}
                          </span>
                        </div>
                      )}
                      {displayedFields.slice(0, 4).map((f) => (
                        <div key={f.key} className="flex justify-between gap-3">
                          <span className="text-text-muted truncate">{f.label}</span>
                          <span className="font-semibold text-text-primary text-right truncate">
                            {renderCellDisplayValue(f, rec)}
                          </span>
                        </div>
                      ))}
                      <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
                        <span className="text-text-muted tabular-nums">
                          {formatDate(rec.updated_at)}
                        </span>
                        <div className="flex items-center gap-2">
                          {canRaiseQueries && !showArchived && (
                            <button
                              type="button"
                              onClick={() =>
                                setRaiseQueryTarget({
                                  category: activeCategory,
                                  record: rec,
                                })
                              }
                              className="nirf-btn nirf-btn-secondary min-h-[30px] px-2.5 text-xs"
                            >
                              Query
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailRecord(rec)}
                            className="text-accent-text font-bold inline-flex items-center gap-1"
                          >
                            <PortalIcon name="eye" />
                            <span>Details</span>
                          </button>
                          {userCanWriteCategory && (
                            <button
                              type="button"
                              onClick={() => void handleArchiveRestore(rec)}
                              className={`min-h-[30px] px-1 font-bold ${
                                showArchived ? "text-accent-text" : "text-semantic-error"
                              }`}
                            >
                              {showArchived ? "Restore" : "Remove"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {records.length > renderLimit && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-border bg-bg-2 px-3 py-2 text-xs text-text-muted">
                    <span className="tabular-nums">
                      Rendering {visibleRecords.length} of {records.length} loaded rows
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRenderLimit((prev) => prev + 100)}
                        className="nirf-btn nirf-btn-secondary min-h-[32px] px-2.5 text-xs"
                      >
                        Show +100 rows
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenderLimit(records.length)}
                        className="nirf-btn nirf-btn-ghost min-h-[32px] px-2.5 text-xs text-accent-text"
                      >
                        Show all ({records.length})
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {sessionStatus === "authenticated" && userCanAccessRecords && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-text-muted pt-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="tabular-nums">
                    Showing {records.length} of {totalRecords} records · Page {page + 1} of{" "}
                    {Math.max(1, Math.ceil(totalRecords / pageSize))}
                  </span>
                  <label className="inline-flex items-center gap-1.5 font-semibold text-text-primary">
                    <span>Rows:</span>
                    <select
                      aria-label="Rows per page"
                      value={String(pageSize)}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value) || 100);
                        setPage(0);
                      }}
                      className="nirf-input min-h-[32px] py-1 px-2 text-xs w-auto"
                    >
                      <option value="20">20</option>
                      <option value="50">50</option>
                      <option value="100">100</option>
                      <option value="250">250</option>
                      <option value="500">500</option>
                      <option value="2000">All (up to 2000)</option>
                    </select>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={(page + 1) * pageSize >= totalRecords}
                    onClick={() => setPage((p) => p + 1)}
                    className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Collapsible Source Field Specification */}
          <details className="nirf-card p-5">
            <summary className="cursor-pointer text-xs font-bold text-text-primary flex items-center justify-between">
              <span>
                Complete Original Field Specification ({activeCategory.fields.length} source fields)
              </span>
              <span className="font-mono text-text-muted">{activeCategory.dimension}</span>
            </summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-4 mt-4 border-t border-border text-xs">
              {activeCategory.fields.map((f) => (
                <div
                  key={f.key}
                  className="p-3 rounded-[var(--r-sm)] border border-border bg-panel-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-accent-text">
                      Col {f.key}
                    </span>
                    <span className="text-text-muted font-mono">
                      {f.computed ? "Computed" : f.type}
                    </span>
                  </div>
                  <p className="font-bold text-text-primary mt-1">{f.label}</p>
                  {f.options.length > 0 && (
                    <p className="text-text-muted mt-0.5">
                      Options: {f.options.join(", ")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </details>
        </div>
      )}

      {/* DETAIL MODAL */}
      <NirfModal
        open={Boolean(detailRecord)}
        onClose={() => setDetailRecord(null)}
        title={`${activeCategory.name} — Complete Source Record`}
        subtitle={
          detailRecord
            ? `Revision ${detailRecord.revision} · Updated ${formatDateTime(detailRecord.updated_at)}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {detailRecord && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {activeCategory.fields.map((f) => (
                <div
                  key={f.key}
                  className="p-3 rounded-[var(--r-sm)] bg-panel-2 border border-border"
                >
                  <p className="text-text-muted font-semibold">{f.label}</p>
                  <p className="font-bold text-text-primary mt-1">
                    {renderCellDisplayValue(f, detailRecord)}
                  </p>
                </div>
              ))}
            </div>

            {(queriesByRecordId.get(detailRecord.id) || []).length > 0 && (
              <div className="space-y-2 pt-3 border-t border-border text-xs">
                <p className="font-bold text-text-primary">
                  Row Queries &amp; Correction History
                </p>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {(queriesByRecordId.get(detailRecord.id) || []).map((q) => (
                    <div
                      key={q.id}
                      className="p-3 rounded-[var(--r-sm)] border border-border bg-panel-2 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-text-primary">
                          {q.created_by_name} ({reviewerRoleLabel(q.created_by_role)})
                          {q.field_label ? ` · ${q.field_label}` : ""}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${queryStatusMeta(q.status).badgeClass}`}
                        >
                          {queryStatusMeta(q.status).label}
                        </span>
                      </div>
                      <p className="text-text-primary">{q.message}</p>
                      {q.coordinator_reply && (
                        <p className="text-[11px] text-semantic-info">
                          Reply: {q.coordinator_reply}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {q.status === "open" && (
                          <button
                            type="button"
                            disabled={queryActionBusy === q.id}
                            onClick={() => void handleBannerQueryAction(q, "resolve")}
                            className="nirf-btn nirf-btn-secondary min-h-[30px] px-2.5 text-xs"
                          >
                            Mark Fixed
                          </button>
                        )}
                        {canRaiseQueries && q.status !== "closed" && (
                          <button
                            type="button"
                            disabled={queryActionBusy === q.id}
                            onClick={() => void handleBannerQueryAction(q, "close")}
                            className="nirf-btn nirf-btn-secondary min-h-[30px] px-2.5 text-xs text-semantic-success"
                          >
                            Verify &amp; Close
                          </button>
                        )}
                        {canRaiseQueries && q.status !== "open" && (
                          <button
                            type="button"
                            disabled={queryActionBusy === q.id}
                            onClick={() => void handleBannerQueryAction(q, "reopen")}
                            className="nirf-btn nirf-btn-secondary min-h-[30px] px-2.5 text-xs"
                          >
                            Reopen
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-border flex flex-wrap items-center justify-end gap-3">
              {canRaiseQueries && !showArchived && (
                <button
                  type="button"
                  onClick={() => {
                    const targetRec = detailRecord;
                    setDetailRecord(null);
                    setRaiseQueryTarget({
                      category: activeCategory,
                      record: targetRec,
                    });
                  }}
                  className="nirf-btn nirf-btn-secondary text-xs"
                >
                  <span>Raise Query on This Row</span>
                </button>
              )}
              {userCanWriteCategory && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleArchiveRestore(detailRecord)}
                    className="nirf-btn nirf-btn-secondary text-xs"
                  >
                    <span>{showArchived ? "Restore Row" : "Remove Row"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(detailRecord)}
                    className="nirf-btn nirf-btn-primary text-xs"
                  >
                    <span>Edit Record</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </NirfModal>

      {/* ADD / EDIT FORM MODAL */}
      <NirfModal
        open={Boolean(formMode)}
        onClose={() => setFormMode(null)}
        title={`${formMode === "add" ? "Add Record" : "Edit Record"} — ${activeCategory.name}`}
        subtitle="All original source fields preserved. Validated and persisted directly to PostgreSQL."
        maxWidthClass="max-w-3xl"
      >
        {formError && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-[var(--r-sm)] bg-semantic-error-bg border border-semantic-error-border text-xs text-semantic-error font-semibold"
          >
            {formError}
          </div>
        )}

        <form onSubmit={handleSaveRecord} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-3 border-b border-border">
            <div>
              <label className="block font-bold text-text-primary mb-1.5">
                Assessment Cycle *
              </label>
              <select
                required
                disabled={formMode === "edit"}
                value={formCycleId}
                onChange={(e) => setFormCycleId(e.target.value)}
                className="nirf-input"
              >
                <option value="">Select assessment cycle</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {activeCategory.scope !== "institutional" && (
              <div>
                <label className="block font-bold text-text-primary mb-1.5">
                  Owning Department *
                </label>
                <select
                  required
                  disabled={Boolean(member?.department_id) || formMode === "edit"}
                  value={formDeptId}
                  onChange={(e) => setFormDeptId(e.target.value)}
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {activeCategory.fields.map((f) => {
              const fullSpan = /title|remarks|evidence/i.test(f.label);
              return (
                <div key={f.key} className={fullSpan ? "sm:col-span-2" : ""}>
                  <label className="block font-bold text-text-primary mb-1.5">
                    {f.label}
                    <span className="font-mono text-text-muted font-normal ml-1">
                      ({f.key})
                    </span>
                  </label>
                  {f.computed ? (
                    <input
                      type="text"
                      readOnly
                      value="Calculated · Read-Only"
                      className="nirf-input italic text-text-muted"
                    />
                  ) : f.options.length > 0 ? (
                    <select
                      value={String(formValues[f.key] ?? "")}
                      onChange={(e) =>
                        setFormValues({ ...formValues, [f.key]: e.target.value })
                      }
                      className="nirf-input"
                    >
                      <option value="">Not recorded</option>
                      {f.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : /remarks|evidence/i.test(f.label) ? (
                    <textarea
                      rows={2}
                      maxLength={4000}
                      value={String(formValues[f.key] ?? "")}
                      onChange={(e) =>
                        setFormValues({ ...formValues, [f.key]: e.target.value })
                      }
                      className="nirf-input"
                    />
                  ) : (
                    <input
                      type={
                        f.type === "number"
                          ? "number"
                          : f.type === "date" &&
                            (formValues[f.key] === undefined ||
                              formValues[f.key] === "" ||
                              /^\d{4}-\d{2}-\d{2}$/.test(String(formValues[f.key])))
                          ? "date"
                          : "text"
                      }
                      min={f.type === "number" ? 0 : undefined}
                      step={f.type === "number" ? "any" : undefined}
                      maxLength={4000}
                      value={formValues[f.key] ?? ""}
                      onChange={(e) => {
                        const val =
                          f.type === "number"
                            ? e.target.value === ""
                              ? ""
                              : Number(e.target.value)
                            : e.target.value;
                        setFormValues({ ...formValues, [f.key]: val });
                      }}
                      className="nirf-input"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-border flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setFormMode(null)}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={formBusy}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              {formBusy ? "Validating & Saving..." : "Save & Commit Record"}
            </button>
          </div>
        </form>
      </NirfModal>

      {/* STAGED EXCEL IMPORT WIZARD MODAL */}
      <NirfModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={
          importScope === "workbook"
            ? `Multi-Sheet Workbook Import — ${effectiveModuleCode}`
            : `Staged XLSX Import — ${activeCategory.name}`
        }
        subtitle={
          importScope === "workbook"
            ? `Validates and imports all authorized, writable worksheets in this ${effectiveModuleCode} .xlsx workbook.`
            : "Upload original-format .xlsx workbook for schema and department validation before commit."
        }
        maxWidthClass="max-w-xl"
      >
        {importError && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-[var(--r-sm)] border border-semantic-error-border bg-semantic-error-bg text-semantic-error text-xs font-semibold"
          >
            {importError}
          </div>
        )}

        <div className="space-y-4 text-xs">
          {userCanWriteCategory && (
            <div>
              <label className="block font-bold text-text-primary mb-1.5">
                Import Scope
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportScope("workbook");
                    setImportPreview(null);
                    setImportError(null);
                  }}
                  className={`min-h-[40px] px-3 py-2 rounded-[var(--r-sm)] font-bold border transition-colors ${
                    importScope === "workbook"
                      ? "bg-badge-bg text-badge-fg border-border-strong"
                      : "bg-panel-2 text-text-muted border-border hover:border-border-strong"
                  }`}
                >
                  All Writable Sheets ({effectiveModuleCode})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportScope("category");
                    setImportPreview(null);
                    setImportError(null);
                  }}
                  className={`min-h-[40px] px-3 py-2 rounded-[var(--r-sm)] font-bold border transition-colors ${
                    importScope === "category"
                      ? "bg-badge-bg text-badge-fg border-border-strong"
                      : "bg-panel-2 text-text-muted border-border hover:border-border-strong"
                  }`}
                >
                  Active Sheet Only ({activeCategory.name})
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block font-bold text-text-primary mb-1.5">
              Target Assessment Cycle
            </label>
            <select
              value={formCycleId || activeCycleId || cycles[0]?.id || ""}
              onChange={(e) => setFormCycleId(e.target.value)}
              className="nirf-input"
            >
              <option value="">Select cycle</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <label className="block border-2 border-dashed border-border-strong hover:border-accent rounded-[var(--r-md)] p-6 text-center cursor-pointer bg-panel-2 transition-colors">
            <span className="text-2xl text-accent-display inline-flex mb-2">
              <PortalIcon name="xl" />
            </span>
            <p className="font-bold text-text-primary">
              {importFile ? importFile.name : "Choose original-format .xlsx file"}
            </p>
            <p className="text-text-muted mt-1">
              Max 10 MiB · Exact worksheet &amp; column headers verified
            </p>
            <input
              type="file"
              accept=".xlsx,.xls,.xlsm"
              className="sr-only"
              onChange={(e) => {
                setImportFile(e.target.files?.[0] || null);
                setImportPreview(null);
              }}
            />
          </label>

          {importPreview && (
            <div className="rounded-[var(--r-sm)] border border-border bg-panel-2 p-4 space-y-2.5">
              <div className="flex flex-wrap gap-3 font-bold tabular-nums">
                <span className="text-semantic-success inline-flex items-center gap-1">
                  <PortalIcon name="check" />
                  <span>{importPreview.added} Valid Additions</span>
                </span>
                <span className="text-semantic-error inline-flex items-center gap-1">
                  <PortalIcon name="shield" />
                  <span>{importPreview.rejected} Rejected Rows</span>
                </span>
              </div>
              {importPreview.sheets && importPreview.sheets.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-border">
                  {importPreview.sheets.map((s) => (
                    <div
                      key={s.categoryId}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-semibold text-text-primary truncate">
                        {s.sheetName}
                      </span>
                      <span
                        className={`shrink-0 font-bold ${
                          s.status === "valid"
                            ? "text-semantic-success"
                            : s.status === "error"
                            ? "text-semantic-error"
                            : "text-text-muted"
                        }`}
                      >
                        {s.status === "valid"
                          ? `${s.addedCount} rows ready`
                          : s.status === "error"
                          ? `${s.rejectedCount} rejected`
                          : s.note || s.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {importPreview.errors.slice(0, 8).map((err, i) => (
                <p key={i} className="text-semantic-error">
                  {err}
                </p>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-border flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                importBusy ||
                !importFile ||
                (importPreview !== null && !importPreview.isValid)
              }
              onClick={() => void handlePreviewOrCommitImport(Boolean(importPreview))}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              {importBusy
                ? "Validating..."
                : importPreview
                ? "Confirm Transactional Import"
                : "Validate & Preview"}
            </button>
          </div>
        </div>
      </NirfModal>

      <TemplateUpdateModal
        target={updateTemplateTarget}
        onClose={() => setUpdateTemplateTarget(null)}
        cycleId={activeCycleId || cycles[0]?.id || ""}
        onUpdated={(msg) => {
          setActionBanner({ tone: "success", text: msg });
          void loadCategoryData();
          void refreshWorkspace({ silent: true });
        }}
      />

      <RaiseQueryModal
        target={raiseQueryTarget}
        onClose={() => setRaiseQueryTarget(null)}
        onCreated={(msg) => setActionBanner({ tone: "success", text: msg })}
      />
    </div>
  );
}
