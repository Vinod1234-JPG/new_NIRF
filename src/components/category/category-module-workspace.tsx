"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  Download,
  Upload,
  Search,
  CheckCircle2,
  AlertCircle,
  Edit2,
  Archive,
  RotateCcw,
  X,
  BarChart3,
  BookOpen,
  Lock,
  Eye,
  SlidersHorizontal,
  Info,
  ArrowUpRight,
  Table as TableIcon,
  ChevronRight,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { usePlatform } from "@/context/platform-context";
import {
  categories,
  modules,
  categoryById,
  canWrite,
  recordSchema,
  Category,
  RecordData,
} from "@/features/portal/model";
import { WorkbookCode } from "@/types/workbook";

interface CategoryWorkspaceProps {
  moduleCode: WorkbookCode;
  initialCategoryId?: string;
}

export function CategoryModuleWorkspace({
  moduleCode,
  initialCategoryId,
}: CategoryWorkspaceProps) {
  const searchParams = useSearchParams();
  const queryCat = searchParams.get("category");

  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    cycles,
    activeCycleId,
    activeDepartmentId,
    assignments,
    refreshWorkspace,
  } = usePlatform();

  const moduleMeta = modules.find((m) => m.code === moduleCode)!;
  const moduleCategories = categories.filter((c) => c.module === moduleCode);

  const [activeCategoryId, setActiveCategoryId] = useState<string>(() => {
    if (initialCategoryId && categoryById(initialCategoryId)) {
      return initialCategoryId;
    }
    if (queryCat && categoryById(queryCat)?.module === moduleCode) {
      return queryCat;
    }
    return moduleCategories[0]?.id || "";
  });

  useEffect(() => {
    if (queryCat && categoryById(queryCat)?.module === moduleCode) {
      setActiveCategoryId(queryCat);
    }
  }, [queryCat, moduleCode]);

  const activeCategory: Category =
    categoryById(activeCategoryId) || moduleCategories[0];

  const [records, setRecords] = useState<RecordData[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [page, setPage] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Distribution Chart + Accessible Table Toggle
  const [distribution, setDistribution] = useState<
    Array<{ label: string; records: number }>
  >([]);
  const [showDistTable, setShowDistTable] = useState(false);

  // Formula definitions for summary / mixed sheets
  const [sheetFormulas, setSheetFormulas] = useState<
    Array<{ cell: string; normalizedExpression: string; status: string }>
  >([]);

  // Column visibility (first 5 non-computed source columns by default)
  const inputFields = activeCategory.fields.filter((f) => !f.computed);
  const [visibleKeys, setVisibleKeys] = useState<string[]>([]);
  const [showColPicker, setShowColPicker] = useState(false);

  useEffect(() => {
    const cat = categoryById(activeCategory.id);
    const cols = cat ? cat.fields.filter((f) => !f.computed).slice(0, 5).map((f) => f.key) : [];
    setVisibleKeys(cols);
    setPage(0);
    setSearchQuery("");
    setDetailRecord(null);
  }, [activeCategory.id]);

  // Modals: Detail, Add/Edit Form, Import Wizard
  const [detailRecord, setDetailRecord] = useState<RecordData | null>(null);
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editingRecord, setEditingRecord] = useState<RecordData | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string | number>>({});
  const [formDeptId, setFormDeptId] = useState("");
  const [formCycleId, setFormCycleId] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Staged Import Modal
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

  const role = member?.role;
  const isDean = role === "dean";
  const isDeveloper = role === "developer";
  const assignedIds = assignments
    .filter((a) => a.user_id === member?.user_id)
    .map((a) => a.category_id);

  const userCanAccessRecords =
    Boolean(member) &&
    !isDeveloper &&
    (role === "super_admin" ||
      role === "dean" ||
      activeCategory.view === "guidance" ||
      (activeCategory.scope === "verified-department-and-category-assignment" &&
        (role === "department_admin" ||
          assignedIds.includes(activeCategory.id))));

  const userCanWriteCategory =
    Boolean(member) &&
    canWrite(role) &&
    !["guidance", "analytics"].includes(activeCategory.view) &&
    (role === "super_admin" ||
      (activeCategory.scope === "verified-department-and-category-assignment" &&
        (role === "department_admin" ||
          assignedIds.includes(activeCategory.id))));

  const userCanWriteAnyInModule =
    Boolean(member) &&
    canWrite(role) &&
    moduleCategories.some(
      (cat) =>
        !["guidance", "analytics"].includes(cat.view) &&
        (role === "super_admin" ||
          (cat.scope === "verified-department-and-category-assignment" &&
            (role === "department_admin" || assignedIds.includes(cat.id))))
    );

  const groupField = activeCategory.fields.find(
    (f) =>
      !f.computed &&
      /Level \(|Appointment Type|Publication Type|Gender|Stakeholder category|Financial Year|Academic Year|Reporting Period|Origin category|Status at|Mode|Patent Status/i.test(
        f.label
      )
  );

  const loadCategoryData = useCallback(async () => {
    // Load non-confidential formula definitions if sheet has formulas
    if (activeCategory.formulaCount > 0) {
      const fRes = await fetch(
        `/api/portal/formulas?workbook=${moduleCode}&sheet=${encodeURIComponent(
          activeCategory.name
        )}&limit=15`,
        { cache: "no-store" }
      );
      if (fRes.ok) {
        const fData = await fRes.json();
        setSheetFormulas(fData.items || []);
      }
    } else {
      setSheetFormulas([]);
    }

    if (
      sessionStatus !== "authenticated" ||
      !userCanAccessRecords ||
      activeCategory.view === "guidance"
    ) {
      setRecords([]);
      setTotalRecords(0);
      setDistribution([]);
      return;
    }

    setLoadingRecords(true);
    setRecordsError(null);
    try {
      const qs = new URLSearchParams({
        action: "records",
        category: activeCategory.id,
        page: String(page),
        search: searchQuery,
        archived: String(showArchived),
      });
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (activeDepartmentId) qs.set("department", activeDepartmentId);

      const recRes = await fetch(`/api/portal?${qs.toString()}`, {
        cache: "no-store",
      });
      const recJson = await recRes.json();
      if (!recRes.ok) {
        throw new Error(recJson.error || "Unable to fetch records.");
      }
      setRecords(recJson.data || []);
      setTotalRecords(recJson.total || 0);

      if (groupField) {
        const dqs = new URLSearchParams({
          action: "distribution",
          category: activeCategory.id,
          field: groupField.key,
        });
        if (activeCycleId) dqs.set("cycle", activeCycleId);
        if (activeDepartmentId) dqs.set("department", activeDepartmentId);
        const distRes = await fetch(`/api/portal?${dqs.toString()}`, {
          cache: "no-store",
        });
        if (distRes.ok) {
          const distJson = await distRes.json();
          setDistribution(
            (distJson.data || []).map(
              (item: { label: string; records: number }) => ({
                label: item.label,
                records: Number(item.records),
              })
            )
          );
        }
      } else {
        setDistribution([]);
      }
    } catch (err) {
      setRecordsError(
        err instanceof Error ? err.message : "Failed to load category records."
      );
    } finally {
      setLoadingRecords(false);
    }
  }, [
    activeCategory.id,
    activeCategory.name,
    activeCategory.view,
    activeCategory.formulaCount,
    moduleCode,
    sessionStatus,
    userCanAccessRecords,
    page,
    searchQuery,
    showArchived,
    activeCycleId,
    activeDepartmentId,
    groupField,
  ]);

  useEffect(() => {
    void loadCategoryData();
  }, [loadCategoryData]);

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
      setFormMode(null);
      setActionBanner({
        tone: "success",
        text: "Record validated and committed to Supabase. Dashboards updated.",
      });
      await loadCategoryData();
      await refreshWorkspace();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save record."
      );
    } finally {
      setFormBusy(false);
    }
  };

  const handleArchiveRestore = async (rec: RecordData) => {
    const confirmText = showArchived
      ? "Restore this archived record into active datasets?"
      : "Archive this record? It will be excluded from active metrics and exports but retained in audit history.";
    if (!window.confirm(confirmText)) return;

    setActionBanner(null);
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
      text: showArchived ? "Record restored." : "Record archived and audited.",
    });
    await loadCategoryData();
    await refreshWorkspace();
  };

  const handlePreviewOrCommitImport = async (commit: boolean) => {
    if (!importFile) return;
    setImportBusy(true);
    setImportError(null);
    try {
      const isWorkbook = importScope === "workbook";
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
      body.set("module", moduleCode);
      body.set("category", activeCategory.id);
      body.set("cycle", formCycleId || activeCycleId || cycles[0]?.id || "");
      body.set("department", member?.department_id || activeDepartmentId || "");
      body.set("file", importFile);

      const res = await fetch("/api/portal/workbook", { method: "POST", body });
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
        setActionBanner({
          tone: "success",
          text: `Imported ${json.committed} verified record(s)${sheetSummary}.`,
        });
        await loadCategoryData();
        await refreshWorkspace();
      } else {
        setImportPreview(json);
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Failed to process Excel file."
      );
    } finally {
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
      const body = new FormData();
      body.set("operation", "export");
      body.set("category", activeCategory.id);
      body.set("cycle", activeCycleId);
      body.set("department", activeDepartmentId);

      const res = await fetch("/api/portal/workbook", { method: "POST", body });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Export denied or unavailable.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = moduleMeta.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setActionBanner({
        tone: "success",
        text: `Generated authorized exact-template export (${moduleMeta.filename}).`,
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

  const displayedFields = inputFields.filter((f) => visibleKeys.includes(f.key));

  return (
    <div className="space-y-6 pb-12">
      {/* Module Header Banner */}
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 relative overflow-hidden shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-extrabold px-3 py-1 rounded-full bg-forest-800 text-emerald-300 border border-emerald-400/30">
                NIRF {moduleCode}
              </span>
              <span className="text-xs font-semibold text-emerald-200 tabular-nums">
                Reference Weightage: {moduleMeta.weight}% • {moduleCategories.length} Original Worksheets
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {moduleMeta.name}
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
              {moduleMeta.description} Preserving original source headings, data types, validation lists, and formula mappings.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExportTemplate()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-700 text-white font-bold text-xs flex items-center gap-2 border border-emerald-400/20 transition-colors disabled:opacity-50"
            >
              <Download className="h-4 w-4 text-emerald-300" />
              <span>{exportBusy ? "Generating..." : "Export Original Template"}</span>
            </button>

            {userCanWriteAnyInModule && (
              <button
                type="button"
                onClick={() => {
                  setImportScope("workbook");
                  setImportError(null);
                  setImportPreview(null);
                  setImportOpen(true);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-700 text-white font-bold text-xs flex items-center gap-2 border border-emerald-400/20 transition-colors"
              >
                <Upload className="h-4 w-4 text-emerald-300" />
                <span>Import Workbook (.xlsx)</span>
              </button>
            )}

            {userCanWriteCategory && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setImportScope("category");
                    setImportError(null);
                    setImportPreview(null);
                    setImportOpen(true);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-700 text-white font-bold text-xs flex items-center gap-2 border border-emerald-400/20 transition-colors"
                >
                  <Upload className="h-4 w-4 text-emerald-300" />
                  <span>Import Sheet XLSX</span>
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white text-forest-900 hover:bg-forest-50 font-bold text-xs flex items-center gap-2 shadow-sm transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add Record</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Role-Specific Notices */}
      {isDean && (
        <div
          role="status"
          className="donezo-card p-3.5 bg-blue-50 border-blue-200 flex items-center justify-between text-xs text-blue-950"
        >
          <span className="font-semibold">
            Dean Institutional Read-Only Mode: Inspecting authorized module metrics, records, and institutional exports.
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold">
            Read-Only
          </span>
        </div>
      )}

      {isDeveloper && (
        <div
          role="status"
          className="donezo-card p-3.5 bg-purple-50 border-purple-200 flex items-center justify-between text-xs text-purple-950"
        >
          <span className="font-semibold">
            Developer Schema Mode: Institutional records are isolated by default. Inspect original field schemas and formula metadata below.
          </span>
        </div>
      )}

      {actionBanner && (
        <div
          role={actionBanner.tone === "error" ? "alert" : "status"}
          className={`donezo-card p-4 text-xs font-semibold flex items-center justify-between ${
            actionBanner.tone === "success"
              ? "bg-semantic-success-bg border-emerald-300 text-semantic-success"
              : "bg-semantic-error-bg border-rose-300 text-semantic-error"
          }`}
        >
          <div className="flex items-center gap-2">
            {actionBanner.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{actionBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Worksheet Category Navigation Strip (All 36 Exact Categories in Source Order) */}
      <div className="donezo-card p-2">
        <div
          role="tablist"
          aria-label={`${moduleCode} source categories`}
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {moduleCategories.map((cat) => {
            const active = cat.id === activeCategory.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategoryId(cat.id)}
                className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-2 transition-colors ${
                  active
                    ? "bg-forest-800 text-white shadow-sm"
                    : "text-text-secondary hover:bg-canvas hover:text-text-primary"
                }`}
              >
                <span>{cat.name}</span>
                <span
                  className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                    active
                      ? "bg-forest-900 text-emerald-300"
                      : "bg-canvas text-text-muted"
                  }`}
                >
                  {cat.view === "guidance"
                    ? "Guide"
                    : cat.view === "analytics"
                    ? "Metrics"
                    : `${cat.fields.filter((f) => !f.computed).length} cols`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category Overview & Scope Header */}
      <div className="donezo-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-extrabold text-text-primary">
              {activeCategory.name}
            </h2>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-forest-50 text-forest-800 border border-forest-200">
              {activeCategory.view === "guidance"
                ? "Source Guidance"
                : activeCategory.view === "analytics"
                ? "Read-Only Analytical Summary"
                : "Structured Records & Analytics"}
            </span>
            <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-canvas border border-border text-text-muted">
              {activeCategory.scope}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-text-muted">
            {activeCategory.description}
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs shrink-0 tabular-nums">
          <div className="text-right">
            <p className="font-extrabold text-text-primary text-sm">
              {activeCategory.fields.length} Source Fields
            </p>
            <p className="text-text-muted">
              {activeCategory.formulaCount} Registered Formulas • Cap {activeCategory.capacity} rows
            </p>
          </div>
        </div>
      </div>

      {/* VIEW 1: GUIDANCE (Read Me Sheets) */}
      {activeCategory.view === "guidance" && (
        <div className="donezo-card p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-forest-50 text-forest-800 flex items-center justify-center shrink-0">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-text-primary">
                Source Guidance &amp; Ownership Rules ({moduleCode})
              </h3>
              <p className="text-xs sm:text-sm text-text-muted mt-1 leading-relaxed">
                This Read Me worksheet establishes data collection boundaries for{" "}
                <strong>{moduleMeta.name}</strong>. Select an input category below to view exact fields, add/edit records directly via structured forms, or upload an original-format XLSX file. Calculated spreadsheet cells remain read-only.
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
                  onClick={() => setActiveCategoryId(cat.id)}
                  className="donezo-card donezo-card-hover p-4 text-left flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-mono text-xs font-bold text-forest-800">
                        {cat.dimension}
                      </span>
                      <ChevronRight className="h-4 w-4 text-text-muted" />
                    </div>
                    <h4 className="text-sm font-extrabold text-text-primary">
                      {cat.name}
                    </h4>
                    <p className="text-xs text-text-muted mt-1 line-clamp-2">
                      {cat.description}
                    </p>
                  </div>
                  <div className="pt-3 mt-3 border-t border-border flex items-center justify-between text-xs text-text-secondary font-semibold">
                    <span>
                      {cat.view === "analytics"
                        ? "Calculated Metrics"
                        : `${cat.fields.filter((f) => !f.computed).length} Input Fields`}
                    </span>
                    <span className="font-mono text-forest-800">Open →</span>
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
            <div className="donezo-card p-4 bg-semantic-warning-bg border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
              <Info className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <p>
                <strong>Important Notice:</strong> PR Summary tracks internal stakeholder contact coverage and survey readiness only. Official NIRF Perception marks are external national survey metrics and are never fabricated here.
              </p>
            </div>
          )}

          <div className="donezo-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-text-primary">
                  Analytical Calculation Status
                </h3>
                <p className="text-xs text-text-muted">
                  Calculations remain unavailable until verified database inputs and supported formulas pass backend evaluation.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-semantic-warning-bg text-semantic-warning text-xs font-bold self-start">
                Calculation Pending Verified Inputs
              </span>
            </div>

            {sheetFormulas.length > 0 && (
              <div className="table-scroll rounded-2xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                    <tr>
                      <th className="py-3 px-4">Cell</th>
                      <th className="py-3 px-4">Original Formula Expression</th>
                      <th className="py-3 px-4">Evaluation State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-surface">
                    {sheetFormulas.map((sf) => (
                      <tr key={sf.cell}>
                        <td className="py-2.5 px-4 font-mono font-bold text-forest-800">
                          {sf.cell}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-text-secondary">
                          ={sf.normalizedExpression}
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold ${
                              sf.status === "PENDING_CORRECTION"
                                ? "bg-semantic-error-bg text-semantic-error"
                                : "bg-canvas border border-border text-text-secondary"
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
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="donezo-card p-5">
              <p className="text-xs font-bold text-text-muted uppercase">
                Records in Active Scope
              </p>
              <p className="text-2xl font-extrabold text-text-primary mt-2 tabular-nums">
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

            <div className="donezo-card p-5">
              <p className="text-xs font-bold text-text-muted uppercase">
                Source Input Columns
              </p>
              <p className="text-2xl font-extrabold text-text-primary mt-2 tabular-nums">
                {inputFields.length}
                <span className="text-xs font-semibold text-text-muted ml-1.5">
                  / {activeCategory.fields.length} total fields
                </span>
              </p>
              <p className="text-xs text-text-muted mt-1">
                Calculated fields locked read-only
              </p>
            </div>

            <div className="donezo-card p-5">
              <p className="text-xs font-bold text-text-muted uppercase">
                Category Calculation Status
              </p>
              <p className="text-lg font-extrabold text-semantic-warning mt-2">
                {activeCategory.formulaCount > 0
                  ? `${activeCategory.formulaCount} Registered`
                  : "Direct Record Table"}
              </p>
              <p className="text-xs text-text-muted mt-1">
                {activeCategory.formulaCount > 0
                  ? "Requires verified database evaluation"
                  : "Record totals computed via SQL aggregates"}
              </p>
            </div>
          </div>

          {/* Distribution Visualization Card (when supported field exists) */}
          {groupField && (
            <div className="donezo-card p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-text-primary">
                    Record Breakdown by {groupField.label}
                  </h3>
                  <p className="text-xs text-text-muted">
                    Actual record counts in current authorized scope (not official NIRF scores).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDistTable(!showDistTable)}
                  className="px-3 py-1.5 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-canvas flex items-center gap-1.5 self-start"
                >
                  <TableIcon className="h-3.5 w-3.5" />
                  <span>{showDistTable ? "Chart View" : "Accessible Table"}</span>
                </button>
              </div>

              {sessionStatus !== "authenticated" || !userCanAccessRecords ? (
                <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
                  <BarChart3 className="h-7 w-7 mx-auto mb-2 text-text-muted" />
                  Sign in with an authorized account to render category distribution analytics. No synthetic chart values are displayed.
                </div>
              ) : distribution.length === 0 ? (
                <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
                  No imported or entered records yet for this filter scope. Import XLSX or add a record to visualize distributions.
                </div>
              ) : showDistTable ? (
                <div className="table-scroll rounded-2xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-canvas border-b border-border font-bold text-text-muted">
                      <tr>
                        <th className="py-2.5 px-4">{groupField.label}</th>
                        <th className="py-2.5 px-4">Record Count</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {distribution.map((d) => (
                        <tr key={d.label}>
                          <td className="py-2.5 px-4 font-semibold">{d.label}</td>
                          <td className="py-2.5 px-4 tabular-nums">{d.records}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={distribution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE9" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: "#4B5565", fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fill: "#4B5565", fontSize: 12 }} />
                      <Tooltip />
                      <Bar
                        dataKey="records"
                        fill="var(--brand-800)"
                        radius={[6, 6, 0, 0]}
                        name="Records"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}

          {/* Records Table Card */}
          <div className="donezo-card p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                  <input
                    type="search"
                    aria-label="Search category records"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setPage(0);
                    }}
                    placeholder="Search records..."
                    className="min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-border text-xs bg-surface text-text-primary focus:outline-none focus:ring-1 focus:ring-forest-800 w-60"
                  />
                </div>

                <label className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary cursor-pointer px-2">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => {
                      setShowArchived(e.target.checked);
                      setPage(0);
                    }}
                  />
                  <span>Show archived</span>
                </label>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowColPicker(!showColPicker)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-canvas flex items-center gap-1.5"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Columns ({displayedFields.length})</span>
                  </button>

                  {showColPicker && (
                    <div className="absolute left-0 mt-2 w-64 rounded-2xl border border-border bg-surface p-3 shadow-xl z-40 max-h-72 overflow-y-auto space-y-1.5">
                      <p className="text-xs font-extrabold text-text-primary pb-1 border-b border-border">
                        Visible Summary Columns
                      </p>
                      {inputFields.map((f) => (
                        <label
                          key={f.key}
                          className="flex items-center gap-2 text-xs cursor-pointer py-0.5"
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
                          <span className="truncate">{f.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {userCanWriteCategory && (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm self-start md:self-auto"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Record</span>
                </button>
              )}
            </div>

            {recordsError && (
              <div className="p-3 rounded-xl bg-semantic-error-bg text-semantic-error text-xs font-semibold">
                {recordsError}
              </div>
            )}

            {sessionStatus !== "authenticated" ? (
              <div className="p-10 rounded-2xl border border-border bg-canvas/50 text-center space-y-3">
                <Lock className="h-8 w-8 text-forest-800 mx-auto" />
                <div className="space-y-1">
                  <h4 className="text-sm font-extrabold text-text-primary">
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
                  className="inline-flex min-h-[40px] items-center gap-2 px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold"
                >
                  <span>Go to Role Login</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : !userCanAccessRecords ? (
              <div className="p-10 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
                Your active role or department category assignment does not grant read access to this category.
              </div>
            ) : loadingRecords ? (
              <div className="p-10 text-center text-xs text-text-muted">
                Loading scoped records from database...
              </div>
            ) : records.length === 0 ? (
              <div className="p-10 rounded-2xl border border-border bg-canvas/50 text-center space-y-2">
                <p className="text-sm font-extrabold text-text-primary">
                  {searchQuery ? "No Matching Records" : "No Records Imported or Added Yet"}
                </p>
                <p className="text-xs text-text-muted max-w-md mx-auto">
                  {searchQuery
                    ? "Try clearing search terms or changing filters."
                    : "Empty means no records have been imported or created for this scope yet. Use Import XLSX or Add Record to begin."}
                </p>
              </div>
            ) : (
              <div className="table-scroll rounded-2xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                    <tr>
                      {displayedFields.map((f) => (
                        <th key={f.key} className="py-3 px-4 whitespace-nowrap">
                          {f.label}
                        </th>
                      ))}
                      <th className="py-3 px-4 whitespace-nowrap">Updated</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-surface">
                    {records.map((rec) => (
                      <tr key={rec.id} className="hover:bg-forest-50/40">
                        {displayedFields.map((f) => (
                          <td
                            key={f.key}
                            className="py-3 px-4 font-medium text-text-primary max-w-[220px] truncate"
                          >
                            {rec.values[f.key] !== undefined &&
                            rec.values[f.key] !== ""
                              ? String(rec.values[f.key])
                              : "—"}
                          </td>
                        ))}
                        <td className="py-3 px-4 text-text-muted tabular-nums whitespace-nowrap">
                          {new Date(rec.updated_at).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setDetailRecord(rec)}
                            className="px-2.5 py-1 rounded-lg hover:bg-forest-50 text-forest-800 font-bold inline-flex items-center gap-1"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Details</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {sessionStatus === "authenticated" && userCanAccessRecords && (
              <div className="flex items-center justify-between text-xs text-text-muted pt-2">
                <span className="tabular-nums">
                  Page {page + 1} of {Math.max(1, Math.ceil(totalRecords / 20))} ({totalRecords} total)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="px-3 py-1.5 rounded-xl border border-border bg-surface font-bold disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={(page + 1) * 20 >= totalRecords}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-3 py-1.5 rounded-xl border border-border bg-surface font-bold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Collapsible Source Field Specification Reference */}
          <details className="donezo-card p-5">
            <summary className="cursor-pointer text-xs font-extrabold text-text-primary flex items-center justify-between">
              <span>
                Complete Original Field Specification ({activeCategory.fields.length} source fields)
              </span>
              <span className="font-mono text-text-muted">{activeCategory.dimension}</span>
            </summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-4 mt-4 border-t border-border text-xs">
              {activeCategory.fields.map((f) => (
                <div
                  key={f.key}
                  className="p-3 rounded-xl border border-border bg-canvas/50"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-forest-800">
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
      {detailRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Record details"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-2xl bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div>
                <h3 className="text-base font-extrabold text-text-primary">
                  {activeCategory.name} — Complete Source Record
                </h3>
                <p className="text-xs text-text-muted mt-0.5 tabular-nums">
                  Revision {detailRecord.revision} • Updated{" "}
                  {new Date(detailRecord.updated_at).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRecord(null)}
                aria-label="Close detail dialog"
                className="p-2 rounded-full hover:bg-canvas text-text-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {activeCategory.fields.map((f) => (
                <div key={f.key} className="p-3 rounded-xl bg-canvas/60 border border-border">
                  <p className="text-text-muted font-semibold">{f.label}</p>
                  <p className="font-bold text-text-primary mt-1">
                    {f.computed
                      ? "Calculated · Read-Only"
                      : String(detailRecord.values[f.key] ?? "Not recorded")}
                  </p>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-border flex flex-wrap items-center justify-end gap-3">
              {userCanWriteCategory && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleArchiveRestore(detailRecord)}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-canvas flex items-center gap-1.5"
                  >
                    {showArchived ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restore Record</span>
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" />
                        <span>Archive Record</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(detailRecord)}
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-xs flex items-center gap-1.5"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    <span>Edit Record</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT FORM MODAL (Full Category Fields from catalog.json) */}
      {formMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={formMode === "add" ? "Add source record" : "Edit source record"}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-3xl bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div>
                <h3 className="text-base font-extrabold text-text-primary">
                  {formMode === "add" ? "Add Record" : "Edit Record"} — {activeCategory.name}
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  All original source fields preserved. Validated and persisted directly to PostgreSQL without human approval gates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormMode(null)}
                aria-label="Close form dialog"
                className="p-2 rounded-full hover:bg-canvas text-text-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-semantic-error-bg border border-rose-300 text-xs text-semantic-error font-semibold"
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
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface text-text-primary disabled:bg-canvas"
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
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface text-text-primary disabled:bg-canvas"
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
                          className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-canvas text-text-muted italic"
                        />
                      ) : f.options.length > 0 ? (
                        <select
                          value={String(formValues[f.key] ?? "")}
                          onChange={(e) =>
                            setFormValues({ ...formValues, [f.key]: e.target.value })
                          }
                          className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface text-text-primary"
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
                          className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-text-primary"
                        />
                      ) : (
                        <input
                          type={
                            f.type === "number"
                              ? "number"
                              : f.type === "date"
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
                          className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface text-text-primary"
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
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-canvas"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formBusy}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-xs shadow-sm disabled:opacity-50"
                >
                  {formBusy ? "Validating & Saving..." : "Save & Commit Record"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STAGED EXCEL IMPORT WIZARD MODAL */}
      {importOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Import Excel data"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-xl bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div>
                <h3 className="text-base font-extrabold text-text-primary">
                  {importScope === "workbook"
                    ? `Multi-Sheet Workbook Import — ${moduleCode}`
                    : `Staged XLSX Import — ${activeCategory.name}`}
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  {importScope === "workbook"
                    ? `Validates and imports all authorized, writable worksheets in this ${moduleCode} .xlsx workbook in one step.`
                    : "Upload original-format .xlsx workbook for schema and department validation before transactional commit."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Close import wizard"
                className="p-2 rounded-full hover:bg-canvas text-text-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {importError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-semantic-error-bg text-semantic-error text-xs font-semibold"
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
                      className={`min-h-[38px] px-3 py-2 rounded-xl font-bold border transition-colors ${
                        importScope === "workbook"
                          ? "bg-forest-800 text-white border-forest-800"
                          : "bg-surface text-text-secondary border-border hover:bg-canvas"
                      }`}
                    >
                      All Writable Sheets ({moduleCode})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportScope("category");
                        setImportPreview(null);
                        setImportError(null);
                      }}
                      className={`min-h-[38px] px-3 py-2 rounded-xl font-bold border transition-colors ${
                        importScope === "category"
                          ? "bg-forest-800 text-white border-forest-800"
                          : "bg-surface text-text-secondary border-border hover:bg-canvas"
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
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface text-text-primary"
                >
                  <option value="">Select cycle</option>
                  {cycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <label className="block border-2 border-dashed border-border hover:border-forest-600 rounded-2xl p-6 text-center cursor-pointer bg-canvas/40 transition-colors">
                <Upload className="h-7 w-7 text-forest-800 mx-auto mb-2" />
                <p className="font-bold text-text-primary">
                  {importFile ? importFile.name : "Choose original-format .xlsx file"}
                </p>
                <p className="text-text-muted mt-1">Max 10 MiB • Exact worksheet &amp; column headers verified</p>
                <input
                  type="file"
                  accept=".xlsx"
                  className="sr-only"
                  onChange={(e) => {
                    setImportFile(e.target.files?.[0] || null);
                    setImportPreview(null);
                  }}
                />
              </label>

              {importPreview && (
                <div className="rounded-2xl border border-border bg-canvas/60 p-4 space-y-2.5">
                  <div className="flex flex-wrap gap-3 font-bold tabular-nums">
                    <span className="text-semantic-success">
                      {importPreview.added} Valid Additions
                    </span>
                    <span className="text-semantic-error">
                      {importPreview.rejected} Rejected Rows
                    </span>
                  </div>
                  {importPreview.sheets && importPreview.sheets.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-border/60">
                      {importPreview.sheets.map((s) => (
                        <div
                          key={s.categoryId}
                          className="flex items-center justify-between gap-2 text-[11px]"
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
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-border font-bold text-text-secondary"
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
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold disabled:opacity-50"
                >
                  {importBusy
                    ? "Validating..."
                    : importPreview
                    ? "Confirm Transactional Import"
                    : "Validate & Preview"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
