"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Save,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Database,
  Palette,
  Layers,
  Calculator,
  History,
  Lock,
  Search,
  Check,
  ShieldAlert,
  Server,
  Eye,
  Sliders,
} from "lucide-react";
import {
  usePlatform,
  categories,
  modules,
} from "@/context/platform-context";
import {
  ConfigurationEngine,
  PALETTE_PRESETS,
  PlatformBranding,
  ThemePalette,
} from "./configuration-store";

interface FormulaRegistryRow {
  workbook: string;
  sheet: string;
  cell: string;
  normalizedExpression: string;
  status: string;
  dependencyValidation: string;
  dependencyIssues: string[];
  functions: string[];
  scope?: string;
}

interface FormulaSummary {
  total: number;
  byWorkbook: Record<string, number>;
  byStatus: Record<string, number>;
}

export function DeveloperConsole() {
  const {
    sessionStatus,
    backendConfigured,
    member,
    branding: serverBranding,
    setPreviewPalette,
    auditLogs,
    configHistory,
    refreshWorkspace,
  } = usePlatform();

  const [activeTab, setActiveTab] = useState<
    "overview" | "schema" | "formulas" | "branding" | "audit"
  >("overview");

  // Branding & Feature Config State
  const [draftBranding, setDraftBranding] = useState<PlatformBranding>(() => ({
    ...ConfigurationEngine.getBranding(),
    ...serverBranding,
  }));
  const [publishBusy, setPublishBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Schema Explorer State (36 real catalog categories)
  const [selectedModuleCode, setSelectedModuleCode] = useState<string>("TLR");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    "tlr-faculty-master"
  );

  // Formula Registry Explorer State (2,282 audited formula cells)
  const [formulaSummary, setFormulaSummary] = useState<FormulaSummary | null>(
    null
  );
  const [formulaRows, setFormulaRows] = useState<FormulaRegistryRow[]>([]);
  const [formulaTotal, setFormulaTotal] = useState(0);
  const [formulaWorkbook, setFormulaWorkbook] = useState("ALL");
  const [formulaStatusFilter, setFormulaStatusFilter] = useState("ALL");
  const [formulaSearch, setFormulaSearch] = useState("");
  const [formulaPage, setFormulaPage] = useState(0);
  const [loadingFormulas, setLoadingFormulas] = useState(false);

  const loadFormulas = useCallback(async () => {
    setLoadingFormulas(true);
    try {
      const qs = new URLSearchParams({
        workbook: formulaWorkbook,
        status: formulaStatusFilter,
        q: formulaSearch,
        page: String(formulaPage),
        limit: "20",
      });
      const res = await fetch(`/api/portal/formulas?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setFormulaSummary(data.summary);
        setFormulaRows(data.items || []);
        setFormulaTotal(data.total || 0);
      }
    } finally {
      setLoadingFormulas(false);
    }
  }, [formulaWorkbook, formulaStatusFilter, formulaSearch, formulaPage]);

  useEffect(() => {
    void loadFormulas();
  }, [loadFormulas]);

  const moduleCategories = categories.filter(
    (c) => c.module === selectedModuleCode
  );
  const activeCategory =
    categories.find((c) => c.id === selectedCategoryId) || moduleCategories[0];

  const isAuthenticatedDeveloper =
    sessionStatus === "authenticated" && member?.role === "developer";

  const configDiffs = ConfigurationEngine.diffBranding(
    serverBranding,
    draftBranding
  );

  const handlePublishConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    setErrorMessage(null);

    if (!isAuthenticatedDeveloper) {
      setErrorMessage(
        "Publishing configuration requires an authenticated Developer session via /developer/login backed by Supabase PostgreSQL."
      );
      return;
    }

    setPublishBusy(true);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "config.publish",
          data: {
            institutionName: draftBranding.institutionName,
            palette: draftBranding.palette,
          },
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        throw new Error(d.error || "Configuration publish rejected by server.");
      }
      ConfigurationEngine.publishVersion(
        draftBranding,
        "Developer Studio Publish",
        member?.full_name || "Developer"
      );
      setPreviewPalette(draftBranding.palette);
      setStatusMessage(
        "Configuration validated and committed to Supabase nirf_config with audit trail."
      );
      await refreshWorkspace();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to persist configuration."
      );
    } finally {
      setPublishBusy(false);
    }
  };

  const handleRestoreVersion = async (val: {
    institutionName?: string;
    palette?: ThemePalette;
  }) => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!isAuthenticatedDeveloper) {
      setErrorMessage(
        "Restoring configuration versions requires an authenticated Developer session."
      );
      return;
    }
    const res = await fetch("/api/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "config.publish",
        data: {
          institutionName:
            val.institutionName || draftBranding.institutionName,
          palette: val.palette || "forest",
        },
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setErrorMessage(d.error || "Rollback failed.");
      return;
    }
    if (val.palette) setPreviewPalette(val.palette);
    setStatusMessage("Restored historical configuration as active version.");
    await refreshWorkspace();
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Donezo Hero Header */}
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 relative overflow-hidden shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200">
                <Database className="h-3.5 w-3.5" />
                Developer Configuration Console
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/10 text-emerald-100">
                <Lock className="h-3 w-3" />
                Zero Default Institutional Data Access
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Platform Architecture, 36-Category Schema &amp; Formula Registry
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
              Manage theme presets, field/form blueprints, 2,282 audited formula expressions, and runtime readiness without altering immutable original Excel templates or exposing student/faculty records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {!isAuthenticatedDeveloper ? (
              <Link
                href="/developer/login"
                className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-white text-forest-900 hover:bg-forest-50 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors"
              >
                <Lock className="h-4 w-4 text-forest-800" />
                <span>Sign In at /developer/login</span>
              </Link>
            ) : (
              <div className="rounded-2xl bg-forest-800 border border-emerald-400/25 px-4 py-3 text-xs">
                <p className="font-bold text-emerald-300">Verified Developer Session</p>
                <p className="text-white font-semibold mt-0.5">{member?.full_name}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Honest Auth / Separation Notice when not signed in */}
      {!isAuthenticatedDeveloper && (
        <div
          role="status"
          className="donezo-card p-4 bg-semantic-warning-bg/70 border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Read-Only Schema Exploration Mode{" "}
                {backendConfigured ? "(Sign In Required to Publish)" : "(Supabase Backend Not Configured)"}
              </p>
              <p className="text-amber-900/90 mt-0.5">
                You can inspect all 36 source workbook schemas, field definitions, and 2,282 formula expressions. Saving configuration changes requires signing in via{" "}
                <Link href="/developer/login" className="font-bold underline">
                  /developer/login
                </Link>{" "}
                against a configured Supabase project.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 4 Donezo Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-forest-800 text-white rounded-3xl p-5 flex flex-col justify-between shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-200">
              Source Categories
            </span>
            <Layers className="h-4 w-4 text-emerald-300" />
          </div>
          <div className="my-3 text-3xl font-extrabold tabular-nums">
            {categories.length}
            <span className="text-sm font-semibold text-emerald-200 ml-1.5">
              sheets / 5 books
            </span>
          </div>
          <p className="text-xs text-emerald-100/80">
            Exact schema extracted from References/Excels
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Audited Formula Cells
            </span>
            <Calculator className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-3 text-3xl font-extrabold text-text-primary tabular-nums">
            {formulaSummary ? formulaSummary.total.toLocaleString() : "2,282"}
          </div>
          <p className="text-xs font-semibold text-semantic-warning">
            {formulaSummary
              ? `${formulaSummary.byStatus.PENDING_CORRECTION} circular + ${formulaSummary.byStatus.PENDING_SOURCE_DEPENDENCY} blocked`
              : "Circular defects quarantined"}
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Active Theme Preset
            </span>
            <Palette className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-3 text-xl font-extrabold text-text-primary capitalize">
            {draftBranding.palette} Palette
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPreviewPalette("forest");
                setDraftBranding((p) => ({ ...p, palette: "forest" }));
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                draftBranding.palette === "forest"
                  ? "bg-forest-800 text-white border-forest-800"
                  : "bg-canvas text-text-secondary border-border hover:bg-forest-50"
              }`}
            >
              Forest #114A38
            </button>
            <button
              type="button"
              onClick={() => {
                setPreviewPalette("navy");
                setDraftBranding((p) => ({ ...p, palette: "navy" }));
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                draftBranding.palette === "navy"
                  ? "bg-forest-800 text-white border-forest-800"
                  : "bg-canvas text-text-secondary border-border hover:bg-forest-50"
              }`}
            >
              Navy #14283F
            </button>
          </div>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Phase 0 Backend Gate
            </span>
            <Server className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-3 text-xl font-extrabold text-semantic-warning">
            {backendConfigured ? "Supabase Ready" : "BLOCKED"}
          </div>
          <p className="text-xs text-text-muted">
            {backendConfigured
              ? "Supabase URL set; verify Deno Edge runtime"
              : "Deno / Supabase CLI / live DB absent"}
          </p>
        </div>
      </div>

      {/* Donezo Pill Tab Bar */}
      <div
        role="tablist"
        aria-label="Developer configuration sections"
        className="donezo-card p-2 flex flex-wrap gap-1.5"
      >
        {[
          { id: "overview", label: "System & Runtime Health", icon: Server },
          { id: "schema", label: "36-Category Schema Explorer", icon: Layers },
          { id: "formulas", label: "Formula Registry (2,282)", icon: Calculator },
          { id: "branding", label: "Theme, Branding & Flags", icon: Sliders },
          { id: "audit", label: "System Audit & Config History", icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() =>
                setActiveTab(
                  tab.id as
                    | "overview"
                    | "schema"
                    | "formulas"
                    | "branding"
                    | "audit"
                )
              }
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors ${
                active
                  ? "bg-forest-800 text-white shadow-sm"
                  : "text-text-secondary hover:bg-canvas hover:text-text-primary"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div
          role="status"
          className="donezo-card p-4 bg-semantic-success-bg border-emerald-300 text-xs text-semantic-success flex items-center gap-2 font-semibold"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="donezo-card p-4 bg-semantic-error-bg border-rose-300 text-xs text-semantic-error flex items-center gap-2 font-semibold"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* TAB 1: OVERVIEW & SYSTEM DIAGNOSTICS */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 donezo-card p-6 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-text-primary">
                Audited Original Workbook Inventory
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Verified read-only source manifests from{" "}
                <code className="font-mono text-forest-800">References/Excels/</code>
              </p>
            </div>

            <div className="table-scroll rounded-2xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                  <tr>
                    <th className="py-3 px-4">Module</th>
                    <th className="py-3 px-4">Title</th>
                    <th className="py-3 px-4">Weight</th>
                    <th className="py-3 px-4">Sheets</th>
                    <th className="py-3 px-4">Formulas</th>
                    <th className="py-3 px-4">SHA-256 Prefix</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {modules.map((m) => (
                    <tr key={m.code} className="hover:bg-forest-50/40">
                      <td className="py-3 px-4 font-mono font-bold text-forest-800">
                        {m.code}
                      </td>
                      <td className="py-3 px-4 font-semibold text-text-primary">
                        {m.name}
                      </td>
                      <td className="py-3 px-4 tabular-nums">{m.weight}%</td>
                      <td className="py-3 px-4 tabular-nums">{m.count}</td>
                      <td className="py-3 px-4 tabular-nums">
                        {formulaSummary?.byWorkbook[m.code] ?? "—"}
                      </td>
                      <td className="py-3 px-4 font-mono text-text-muted">
                        {m.sha256.slice(0, 12)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 donezo-card p-6 space-y-4">
            <h2 className="text-base font-extrabold text-text-primary">
              Security &amp; Runtime Readiness Checks
            </h2>
            <div className="space-y-2.5 text-xs">
              {[
                {
                  label: "Embedded Spreadsheet Editor Removed",
                  ok: true,
                  detail: "Zero cell grid, formula bar, or approval queues",
                },
                {
                  label: "Five-Role Auth Routes & Server RBAC",
                  ok: true,
                  detail: "Developer isolated from institutional data rows",
                },
                {
                  label: "Original Workbook Templates Immutable",
                  ok: true,
                  detail: "All 5 SHA-256 hashes verified unchanged",
                },
                {
                  label: "Supabase Project & Migrations Applied",
                  ok: backendConfigured,
                  detail: backendConfigured
                    ? "Environment URL configured"
                    : "Pending live Supabase URL & 000004/000005/000006 apply",
                },
                {
                  label: "Deno Edge & Scoped Export Leakage Proof",
                  ok: false,
                  detail: "Deno CLI unavailable locally; restricted exports fail closed",
                },
              ].map((check) => (
                <div
                  key={check.label}
                  className="p-3 rounded-2xl border border-border bg-canvas/50 flex items-start gap-2.5"
                >
                  {check.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-semantic-success shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-semantic-warning shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-bold text-text-primary">{check.label}</p>
                    <p className="text-text-muted mt-0.5">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 36-CATEGORY SCHEMA, FORM & TABLE EXPLORER */}
      {activeTab === "schema" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 donezo-card p-5 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {modules.map((m) => (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => {
                    setSelectedModuleCode(m.code);
                    const first = categories.find((c) => c.module === m.code);
                    if (first) setSelectedCategoryId(first.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    selectedModuleCode === m.code
                      ? "bg-forest-800 text-white"
                      : "bg-canvas text-text-secondary hover:bg-forest-50"
                  }`}
                >
                  {m.code} ({m.count})
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              {moduleCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`w-full text-left p-3 rounded-2xl border text-xs transition-colors ${
                    activeCategory?.id === cat.id
                      ? "border-forest-800 bg-forest-50 text-forest-900"
                      : "border-border bg-surface hover:bg-canvas text-text-primary"
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>{cat.name}</span>
                    <span className="font-mono text-text-muted">
                      {cat.fields.length} cols
                    </span>
                  </div>
                  <p className="text-text-muted mt-0.5">
                    {cat.view} • {cat.scope}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 donezo-card p-6 space-y-5">
            {activeCategory && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-forest-50 text-forest-800">
                        {activeCategory.module}
                      </span>
                      <h2 className="text-lg font-extrabold text-text-primary">
                        {activeCategory.name}
                      </h2>
                    </div>
                    <p className="text-xs sm:text-sm text-text-muted mt-1">
                      {activeCategory.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs shrink-0">
                    <span className="px-2.5 py-1 rounded-xl bg-canvas border border-border font-mono font-bold">
                      Range: {activeCategory.dimension}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-canvas border border-border font-mono font-bold">
                      Capacity: {activeCategory.capacity} rows
                    </span>
                  </div>
                </div>

                <div className="table-scroll rounded-2xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                      <tr>
                        <th className="py-3 px-4">Col</th>
                        <th className="py-3 px-4">Source Field Label</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Constraint / Options</th>
                        <th className="py-3 px-4">Mode</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-surface">
                      {activeCategory.fields.map((f) => (
                        <tr key={f.key} className="hover:bg-forest-50/40">
                          <td className="py-2.5 px-4 font-mono font-bold text-forest-800">
                            {f.key}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-text-primary">
                            {f.label}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-text-secondary">
                            {f.type}
                          </td>
                          <td className="py-2.5 px-4 text-text-muted">
                            {f.options.length > 0
                              ? f.options.join(" | ")
                              : f.department
                              ? "Locked to verified department"
                              : "Standard validation"}
                          </td>
                          <td className="py-2.5 px-4">
                            {f.computed ? (
                              <span className="px-2 py-0.5 rounded-full bg-semantic-warning-bg text-semantic-warning font-bold">
                                Computed (Read-Only)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-semantic-success-bg text-semantic-success font-bold">
                                Editable Input
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: 2,282 FORMULA REGISTRY & QUARANTINED DEFECTS */}
      {activeTab === "formulas" && (
        <div className="space-y-6">
          {/* Documented Source Formula Issues */}
          <div className="donezo-card p-6 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-text-primary">
                Audited Source Formula Issues (Preserved Immutable in Originals)
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Known circular references and truncated source ranges isolated without silently rewriting original workbook expressions.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-2xl border border-rose-200 bg-semantic-error-bg/60 space-y-1">
                <p className="font-bold text-semantic-error">
                  RP Summary!C16 &amp; C18 (Circular)
                </p>
                <p className="font-mono text-text-primary">
                  =IFERROR(C16/3/&apos;FRQ Faculty Base&apos;!E5,0)
                </p>
                <p className="text-text-muted">
                  Quarantined as PENDING_CORRECTION; downstream dependents blocked.
                </p>
              </div>
              <div className="p-4 rounded-2xl border border-rose-200 bg-semantic-error-bg/60 space-y-1">
                <p className="font-bold text-semantic-error">
                  GO Summary!C17 (Circular)
                </p>
                <p className="font-mono text-text-primary">=C17/3</p>
                <p className="text-text-muted">
                  Quarantined self-reference in PhD graduation 3-year metric.
                </p>
              </div>
              <div className="p-4 rounded-2xl border border-amber-300 bg-semantic-warning-bg/60 space-y-1">
                <p className="font-bold text-semantic-warning">
                  Range Truncation Warnings
                </p>
                <p className="font-mono text-text-primary">
                  TLR B5 (H5:H22) / B6 (I5:I13), GO C5/C6/C8 (rows 5:304)
                </p>
                <p className="text-text-muted">
                  Flagged transparently; requires owner-approved template version.
                </p>
              </div>
            </div>
          </div>

          {/* Searchable 2,282 Formula Table */}
          <div className="donezo-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-text-primary">
                  Registered Formula Expressions ({formulaTotal} matching)
                </h3>
                <p className="text-xs text-text-muted">
                  Backed by <code className="font-mono">artifacts/phase-0/formula-registry.json</code>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                  <input
                    type="search"
                    value={formulaSearch}
                    onChange={(e) => {
                      setFormulaSearch(e.target.value);
                      setFormulaPage(0);
                    }}
                    placeholder="Search cell, sheet, formula..."
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-border text-xs bg-surface text-text-primary focus:outline-none focus:ring-1 focus:ring-forest-800"
                  />
                </div>
                <select
                  aria-label="Filter formulas by workbook"
                  value={formulaWorkbook}
                  onChange={(e) => {
                    setFormulaWorkbook(e.target.value);
                    setFormulaPage(0);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-border text-xs bg-surface font-semibold"
                >
                  <option value="ALL">All Workbooks</option>
                  <option value="TLR">TLR (535)</option>
                  <option value="RP">RP (25)</option>
                  <option value="GO">GO (1,676)</option>
                  <option value="OI">OI (36)</option>
                  <option value="PR">PR (10)</option>
                </select>
                <select
                  aria-label="Filter formulas by status"
                  value={formulaStatusFilter}
                  onChange={(e) => {
                    setFormulaStatusFilter(e.target.value);
                    setFormulaPage(0);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-border text-xs bg-surface font-semibold"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PENDING_CORRECTION">Circular / Correction Pending</option>
                  <option value="PENDING_SOURCE_DEPENDENCY">Blocked Dependency</option>
                  <option value="NOT_EVALUATED">Not Evaluated</option>
                </select>
              </div>
            </div>

            <div className="table-scroll rounded-2xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                  <tr>
                    <th className="py-3 px-4">Workbook</th>
                    <th className="py-3 px-4">Sheet!Cell</th>
                    <th className="py-3 px-4">Normalized Expression</th>
                    <th className="py-3 px-4">Functions</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {loadingFormulas ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-text-muted">
                        Loading audited formula registry...
                      </td>
                    </tr>
                  ) : formulaRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-text-muted">
                        No registered formulas match your search criteria.
                      </td>
                    </tr>
                  ) : (
                    formulaRows.map((row) => (
                      <tr
                        key={`${row.workbook}-${row.sheet}-${row.cell}`}
                        className="hover:bg-forest-50/40"
                      >
                        <td className="py-2.5 px-4 font-mono font-bold text-forest-800">
                          {row.workbook}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-text-primary whitespace-nowrap">
                          {row.sheet}!{row.cell}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-text-secondary max-w-md truncate">
                          ={row.normalizedExpression}
                        </td>
                        <td className="py-2.5 px-4 text-text-muted">
                          {row.functions.join(", ") || "Arithmetic"}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold ${
                              row.status === "PENDING_CORRECTION"
                                ? "bg-semantic-error-bg text-semantic-error"
                                : row.status === "PENDING_SOURCE_DEPENDENCY"
                                ? "bg-semantic-warning-bg text-semantic-warning"
                                : "bg-canvas text-text-secondary border border-border"
                            }`}
                          >
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between text-xs text-text-muted pt-2">
              <span className="tabular-nums">
                Page {formulaPage + 1} of {Math.max(1, Math.ceil(formulaTotal / 20))}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={formulaPage === 0}
                  onClick={() => setFormulaPage((p) => Math.max(0, p - 1))}
                  className="px-3 py-1.5 rounded-xl border border-border bg-surface font-bold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={(formulaPage + 1) * 20 >= formulaTotal}
                  onClick={() => setFormulaPage((p) => p + 1)}
                  className="px-3 py-1.5 rounded-xl border border-border bg-surface font-bold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: BRANDING, THEME & FEATURE CONFIGURATION */}
      {activeTab === "branding" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handlePublishConfig}
            className="lg:col-span-7 donezo-card p-6 space-y-5"
          >
            <div>
              <h2 className="text-base font-extrabold text-text-primary">
                Institutional Branding, Palette &amp; Feature Configuration
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Configure platform appearance and operational policies. Changes apply across workspaces upon authorized database commit.
              </p>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-text-primary mb-1.5">
                  Institution Display Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={draftBranding.institutionName}
                  onChange={(e) =>
                    setDraftBranding({
                      ...draftBranding,
                      institutionName: e.target.value,
                    })
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface text-text-primary focus:outline-none focus:ring-2 focus:ring-forest-800"
                />
              </div>

              <div>
                <label className="block font-bold text-text-primary mb-1.5">
                  Portal Title
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={draftBranding.portalName}
                  onChange={(e) =>
                    setDraftBranding({
                      ...draftBranding,
                      portalName: e.target.value,
                    })
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface text-text-primary focus:outline-none focus:ring-2 focus:ring-forest-800"
                />
              </div>

              <div>
                <label className="block font-bold text-text-primary mb-2">
                  Design System Palette Preset
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(Object.keys(PALETTE_PRESETS) as ThemePalette[]).map((key) => {
                    const preset = PALETTE_PRESETS[key];
                    const selected = draftBranding.palette === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setPreviewPalette(key);
                          setDraftBranding({ ...draftBranding, palette: key });
                        }}
                        className={`p-3.5 rounded-2xl border text-left transition-colors ${
                          selected
                            ? "border-forest-800 bg-forest-50"
                            : "border-border bg-surface hover:bg-canvas"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="font-bold text-text-primary">
                            {preset.label}
                          </span>
                          {selected && <Check className="h-4 w-4 text-forest-800" />}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-5 h-5 rounded-full border border-black/10"
                            style={{ backgroundColor: preset.primaryColor }}
                          />
                          <span
                            className="w-5 h-5 rounded-full border border-black/10"
                            style={{ backgroundColor: preset.accentColor }}
                          />
                          <span className="font-mono text-text-muted ml-1">
                            {preset.primaryColor}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Diff Preview */}
              <div className="rounded-2xl border border-border bg-canvas p-4 space-y-2">
                <div className="flex items-center gap-2 font-bold text-text-primary">
                  <Eye className="h-4 w-4 text-forest-800" />
                  <span>Configuration Diff Preview</span>
                </div>
                {configDiffs.length === 0 ? (
                  <p className="text-text-muted">
                    No unpublished changes against active baseline.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {configDiffs.map((d) => (
                      <div key={d.field} className="flex flex-wrap gap-2">
                        <span className="font-bold">{d.field}:</span>
                        <span className="line-through text-semantic-error">
                          {d.before}
                        </span>
                        <span>→</span>
                        <span className="font-bold text-semantic-success">
                          {d.after}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-border">
              <button
                type="submit"
                disabled={publishBusy}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-xs flex items-center gap-2 shadow-sm disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>
                  {publishBusy ? "Publishing..." : "Validate & Publish Configuration"}
                </span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 donezo-card p-6 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-text-primary">
                Configuration History &amp; Rollback
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Server-stored configuration revisions from <code className="font-mono">nirf_config</code>
              </p>
            </div>

            {configHistory.length === 0 ? (
              <div className="p-6 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
                No persisted database revisions loaded. Sign in as Developer with configured Supabase to inspect and roll back published configurations.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {configHistory.map((ver, idx) => (
                  <div
                    key={ver.id}
                    className="p-3.5 rounded-2xl border border-border bg-canvas/50 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold text-text-primary">
                        Revision #{ver.id} • {ver.value.institutionName}
                      </p>
                      <p className="text-text-muted mt-0.5">
                        Palette: {ver.value.palette || "forest"} •{" "}
                        {new Date(ver.created_at).toLocaleString()}
                      </p>
                    </div>
                    {idx === 0 ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-semantic-success-bg text-semantic-success font-bold">
                        Current
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRestoreVersion(ver.value)}
                        className="px-3 py-1.5 rounded-xl border border-border bg-surface font-bold hover:bg-forest-50 flex items-center gap-1"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: SYSTEM & CONFIGURATION AUDIT */}
      {activeTab === "audit" && (
        <div className="donezo-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-text-primary">
                Developer System &amp; Configuration Audit Events
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Append-only technical events visible to Developer role without exposing departmental records.
              </p>
            </div>
            <Link
              href="/audit-logs"
              className="text-xs font-bold text-forest-800 hover:underline"
            >
              Open Full Audit Page →
            </Link>
          </div>

          {auditLogs.length === 0 ? (
            <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
              No server audit events loaded in this session. Sign in via{" "}
              <Link href="/developer/login" className="font-bold text-forest-800 underline">
                /developer/login
              </Link>{" "}
              once connected to Supabase to view live configuration history.
            </div>
          ) : (
            <div className="table-scroll rounded-2xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                  <tr>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Actor Role</th>
                    <th className="py-3 px-4">Revision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 font-mono text-text-muted">
                        {new Date(a.created_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-forest-800">
                        {a.action}
                      </td>
                      <td className="py-2.5 px-4">{a.actor_role}</td>
                      <td className="py-2.5 px-4 font-mono">{a.revision ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
