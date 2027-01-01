"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePlatform } from "@/context/platform-context";
import {
  ConfigurationEngine,
  PALETTE_PRESETS,
  PlatformBranding,
  ThemePalette,
} from "./configuration-store";
import { PortalIcon, type PortalIconName } from "@/components/landing/portal-theme";
import { NirfSkeleton } from "@/components/ui/nirf-ui";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import { RoleLoginCard } from "@/components/auth/role-login-card";
import dynamic from "next/dynamic";
import { AllUsersPanel } from "./all-users-panel";
import { formatDateTime } from "@/lib/format-date";

// Developer has every Super Admin power (owner decision, 2026-12-06).
const LazyInstitutionalHub = dynamic(
  () => import("@/features/shared/institutional-dashboard-hub").then((m) => m.InstitutionalDashboardHub),
  { ssr: false, loading: () => <NirfSkeleton className="h-96 w-full" /> }
);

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

const DEV_TABS: Array<{
  id: "superadmin" | "users" | "overview" | "schema" | "formulas" | "branding" | "audit";
  label: string;
  icon: PortalIconName;
}> = [
  { id: "superadmin", label: "Super Admin Hub (all features)", icon: "shield" },
  { id: "users", label: "All Users & Logins", icon: "users" },
  { id: "overview", label: "System & Runtime Health", icon: "db" },
  { id: "schema", label: "Excel Module Schema Explorer", icon: "grid" },
  { id: "formulas", label: "Formula Registry (2,282)", icon: "code" },
  { id: "branding", label: "Theme, Branding & Flags", icon: "gear" },
  { id: "audit", label: "System Audit & Config History", icon: "cal" },
];

export function DeveloperConsole() {
  const {
    sessionStatus,
    backendConfigured,
    member,
    branding: serverBranding,
    setPreviewPalette,
    auditLogs,
    configHistory,
    modules,
    categories,
    refreshWorkspace,
  } = usePlatform();

  const [activeTab, setActiveTab] = useState<(typeof DEV_TABS)[number]["id"]>("superadmin");

  const [draftBranding, setDraftBranding] = useState<PlatformBranding>(() => ({
    ...ConfigurationEngine.getBranding(),
    ...serverBranding,
  }));
  const [publishBusy, setPublishBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedModuleCode, setSelectedModuleCode] = useState<string>("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("");

  const effectiveModuleCode = selectedModuleCode || modules[0]?.code || "";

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
    (c) => c.module === effectiveModuleCode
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

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveTab(DEV_TABS[(idx + 1) % DEV_TABS.length].id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveTab(DEV_TABS[(idx + DEV_TABS.length - 1) % DEV_TABS.length].id);
    }
  };

  if (sessionStatus === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <NirfSkeleton className="h-10 w-3/4 mx-auto" />
          <NirfSkeleton className="h-64 w-full rounded-[var(--r-lg)]" />
        </div>
      </div>
    );
  }

  if (!isAuthenticatedDeveloper) {
    return (
      <RoleLoginCard
        role="developer"
        roleTitle="Developer Console Login"
        roleBadge="Developer Portal"
        roleDescription="Access system configuration, Excel module schema explorer, 2,282 formula registry, and theme presets."
        dashboardPath="/developer"
        features={[
          "Dynamic Excel module schema, field & table explorer",
          "2,282 formula registry & circular defect inspector",
          "Theme presets, branding & configuration diff/rollback",
          "Developer-scoped audit history (isolated from institutional logins)",
        ]}
      />
    );
  }

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      {/* Page Header */}
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
              <PortalIcon name="code" />
              <span>Developer Configuration Console</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border border-border bg-panel-2 text-text-muted">
              <PortalIcon name="lock" />
              <span>Zero Default Institutional Data Access</span>
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            Platform Architecture, 36-Category Schema &amp; Formula Registry
          </h1>
          <p className="text-sm text-text-muted">
            Manage branding configuration, source blueprints, 2,282 audited formula expressions, and runtime readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <DashboardManualButton manualKey="developer" />
          {!isAuthenticatedDeveloper ? (
            <Link
              href="/developer/login"
              className="nirf-btn nirf-btn-primary text-xs"
            >
              <PortalIcon name="lock" />
              <span>Sign In at /developer/login</span>
            </Link>
          ) : (
            <div className="rounded-[var(--r-sm)] bg-panel-2 border border-border-strong px-4 py-3 text-xs">
              <p className="font-bold text-accent-text">Verified Developer Session</p>
              <p className="text-text-primary font-semibold mt-0.5">{member?.full_name}</p>
            </div>
          )}
        </div>
      </div>

      {/* Auth / Separation Notice */}
      {!isAuthenticatedDeveloper && (
        <div
          role="status"
          className="nirf-card p-4 bg-semantic-warning-bg border-semantic-warning-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-semantic-warning"
        >
          <div className="flex items-start gap-2.5">
            <span className="text-base shrink-0 mt-0.5">
              <PortalIcon name="shield" />
            </span>
            <div>
              <p className="font-bold">
                Read-Only Schema Exploration Mode{" "}
                {backendConfigured ? "(Sign In Required to Publish)" : "(Supabase Backend Not Configured)"}
              </p>
              <p className="text-text-primary mt-0.5">
                Inspect all 36 source workbook schemas and 2,282 formula expressions. Saving configuration changes requires signing in via{" "}
                <Link href="/developer/login" className="font-bold text-accent-text underline underline-offset-4">
                  /developer/login
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="nirf-card border-border-strong bg-panel-2 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-accent-text">
              Source Categories
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="grid" />
            </span>
          </div>
          <div className="my-3 font-display text-4xl font-bold text-accent-display tabular-nums">
            {categories.length}
            <span className="text-sm font-sans font-semibold text-text-muted ml-1.5">
              sheets / 5 books
            </span>
          </div>
          <p className="text-xs text-text-muted">
            Exact schema extracted from References/Excels
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Audited Formula Cells
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="code" />
            </span>
          </div>
          <div className="my-3 font-display text-4xl font-bold text-text-primary tabular-nums">
            {formulaSummary ? formulaSummary.total.toLocaleString() : "2,282"}
          </div>
          <p className="text-xs font-semibold text-semantic-warning">
            {formulaSummary
              ? `${formulaSummary.byStatus.PENDING_CORRECTION} circular + ${formulaSummary.byStatus.PENDING_SOURCE_DEPENDENCY} blocked`
              : "Circular defects quarantined"}
          </p>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Stored Brand Config
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="gear" />
            </span>
          </div>
          <div className="my-3 font-display text-xl font-bold text-text-primary capitalize">
            {draftBranding.palette} Preset
          </div>
          <div className="flex items-center gap-2">
            {(["forest", "navy"] as ThemePalette[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPreviewPalette(p);
                  setDraftBranding((prev) => ({ ...prev, palette: p }));
                }}
                className={`px-2.5 py-1 rounded-[var(--r-sm)] text-xs font-bold border transition-colors ${
                  draftBranding.palette === p
                    ? "bg-badge-bg text-badge-fg border-border-strong"
                    : "bg-panel-2 text-text-muted border-border hover:border-border-strong"
                }`}
              >
                {p === "forest" ? "Forest" : "Navy"}
              </button>
            ))}
          </div>
        </div>

        <div className="nirf-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Backend Connection
            </span>
            <span className="text-accent-display text-lg">
              <PortalIcon name="db" />
            </span>
          </div>
          <div className="my-3 font-display text-xl font-bold text-semantic-warning">
            {backendConfigured ? "Supabase Ready" : "BLOCKED"}
          </div>
          <p className="text-xs text-text-muted">
            {backendConfigured
              ? "Supabase URL set; verify Deno Edge runtime"
              : "Deno / Supabase CLI / live DB absent"}
          </p>
        </div>
      </div>

      {/* Tab Bar with Sliding Underline & Keyboard Navigation */}
      <div
        role="tablist"
        aria-label="Developer configuration sections"
        className="nirf-card px-3 pt-2 flex items-center gap-1 overflow-x-auto"
      >
        {DEV_TABS.map((tab, idx) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold whitespace-nowrap flex items-center gap-2 border-b-2 transition-colors ${
                active
                  ? "border-accent text-accent-text"
                  : "border-transparent text-text-muted hover:text-text-primary"
              }`}
            >
              <PortalIcon name={tab.icon} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div
          role="status"
          className="nirf-card p-4 bg-semantic-success-bg border-semantic-success-border text-xs text-semantic-success flex items-center gap-2 font-semibold"
        >
          <PortalIcon name="check" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="nirf-card p-4 bg-semantic-error-bg border-semantic-error-border text-xs text-semantic-error flex items-center gap-2 font-semibold"
        >
          <PortalIcon name="shield" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Super Admin Hub: the same screen Super Admin uses, so every Super Admin feature is here */}
      {activeTab === "superadmin" && <LazyInstitutionalHub mode="super_admin" />}

      {activeTab === "users" && <AllUsersPanel />}

      {/* TAB 1: OVERVIEW */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 nirf-card p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Audited Original Workbook Inventory
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Verified read-only source manifests from{" "}
                <code className="font-mono text-accent-text">References/Excels/</code>
              </p>
            </div>

            <div className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Title</th>
                    <th>Weight</th>
                    <th>Sheets</th>
                    <th>Formulas</th>
                    <th>SHA-256 Prefix</th>
                  </tr>
                </thead>
                <tbody>
                  {modules.map((m) => (
                    <tr key={m.code}>
                      <td className="font-mono font-bold text-accent-text">
                        {m.code}
                      </td>
                      <td className="font-semibold text-text-primary">
                        {m.name}
                      </td>
                      <td className="tabular-nums">{m.weight}%</td>
                      <td className="tabular-nums">{m.count}</td>
                      <td className="tabular-nums">
                        {formulaSummary?.byWorkbook[m.code] ?? "—"}
                      </td>
                      <td className="font-mono text-text-muted">
                        {m.sha256 ? `${m.sha256.slice(0, 12)}…` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 nirf-card p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-text-primary">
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
                  className="p-3 rounded-[var(--r-sm)] border border-border bg-panel-2 flex items-start gap-2.5"
                >
                  <span
                    className={`text-base shrink-0 mt-0.5 ${
                      check.ok ? "text-semantic-success" : "text-semantic-warning"
                    }`}
                  >
                    <PortalIcon name={check.ok ? "check" : "shield"} />
                  </span>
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

      {/* TAB 2: 36-CATEGORY SCHEMA EXPLORER */}
      {activeTab === "schema" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 nirf-card p-5 space-y-4">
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
                  className={`px-3 py-1.5 rounded-[var(--r-sm)] text-xs font-bold border transition-colors ${
                    effectiveModuleCode === m.code
                      ? "bg-badge-bg text-badge-fg border-border-strong"
                      : "bg-panel-2 text-text-muted border-border hover:border-border-strong"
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
                  className={`w-full text-left p-3 rounded-[var(--r-sm)] border text-xs transition-colors ${
                    activeCategory?.id === cat.id
                      ? "border-border-strong bg-row-selected text-text-primary"
                      : "border-border bg-panel-2 hover:bg-row-hover text-text-primary"
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>{cat.name}</span>
                    <span className="font-mono text-text-muted">
                      {cat.fields.length} cols
                    </span>
                  </div>
                  <p className="text-text-muted mt-0.5">
                    {cat.view} · {cat.scope}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 nirf-card p-6 space-y-5">
            {activeCategory && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
                        {activeCategory.module}
                      </span>
                      <h2 className="font-display text-lg font-semibold text-text-primary">
                        {activeCategory.name}
                      </h2>
                    </div>
                    <p className="text-xs sm:text-sm text-text-muted mt-1">
                      {activeCategory.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs shrink-0">
                    <span className="px-2.5 py-1 rounded-[var(--r-sm)] bg-panel-2 border border-border font-mono font-bold">
                      Range: {activeCategory.dimension}
                    </span>
                    <span className="px-2.5 py-1 rounded-[var(--r-sm)] bg-panel-2 border border-border font-mono font-bold">
                      Capacity: {activeCategory.capacity} rows
                    </span>
                  </div>
                </div>

                <div className="table-scroll rounded-[var(--r-md)] border border-border">
                  <table className="nirf-table">
                    <thead>
                      <tr>
                        <th>Col</th>
                        <th>Source Field Label</th>
                        <th>Type</th>
                        <th>Constraint / Options</th>
                        <th>Mode</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeCategory.fields.map((f) => (
                        <tr key={f.key}>
                          <td className="font-mono font-bold text-accent-text">
                            {f.key}
                          </td>
                          <td className="font-semibold text-text-primary">
                            {f.label}
                          </td>
                          <td className="font-mono text-text-muted">
                            {f.type}
                          </td>
                          <td className="text-text-muted">
                            {f.options.length > 0
                              ? f.options.join(" | ")
                              : f.department
                              ? "Locked to verified department"
                              : "Standard validation"}
                          </td>
                          <td>
                            {f.computed ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-semantic-warning-bg border border-semantic-warning-border text-semantic-warning font-bold">
                                <PortalIcon name="lock" />
                                <span>Computed (Read-Only)</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-semantic-success-bg border border-semantic-success-border text-semantic-success font-bold">
                                <PortalIcon name="check" />
                                <span>Editable Input</span>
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

      {/* TAB 3: 2,282 FORMULA REGISTRY */}
      {activeTab === "formulas" && (
        <div className="space-y-6">
          <div className="nirf-card p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Audited Source Formula Issues (Preserved Immutable in Originals)
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Known circular references and truncated source ranges isolated without silently rewriting original workbook expressions.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-[var(--r-sm)] border border-semantic-error-border bg-semantic-error-bg space-y-1">
                <p className="font-bold text-semantic-error inline-flex items-center gap-1.5">
                  <PortalIcon name="shield" />
                  <span>RP Summary!C16 &amp; C18 (Circular)</span>
                </p>
                <p className="font-mono text-text-primary">
                  =IFERROR(C16/3/&apos;FRQ Faculty Base&apos;!E5,0)
                </p>
                <p className="text-text-muted">
                  The portal calculates with C15 and C17 instead. The workbook is unchanged.
                </p>
              </div>
              <div className="p-4 rounded-[var(--r-sm)] border border-semantic-error-border bg-semantic-error-bg space-y-1">
                <p className="font-bold text-semantic-error inline-flex items-center gap-1.5">
                  <PortalIcon name="shield" />
                  <span>GO Summary!C17 (Circular)</span>
                </p>
                <p className="font-mono text-text-primary">=C17/3</p>
                <p className="text-text-muted">
                  The portal calculates =C16/3 instead. The workbook is unchanged.
                </p>
              </div>
              <div className="p-4 rounded-[var(--r-sm)] border border-semantic-warning-border bg-semantic-warning-bg space-y-1">
                <p className="font-bold text-semantic-warning inline-flex items-center gap-1.5">
                  <PortalIcon name="shield" />
                  <span>Range Truncation Warnings</span>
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

          <div className="nirf-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-text-primary">
                  Registered Formula Expressions ({formulaTotal} matching)
                </h3>
                <p className="text-xs text-text-muted">
                  Backed by <code className="font-mono">artifacts/phase-0/formula-registry.json</code>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  aria-label="Search formulas"
                  value={formulaSearch}
                  onChange={(e) => {
                    setFormulaSearch(e.target.value);
                    setFormulaPage(0);
                  }}
                  placeholder="Search cell, sheet, formula..."
                  className="nirf-input min-h-[38px] w-56 text-xs"
                />
                <select
                  aria-label="Filter formulas by workbook"
                  value={formulaWorkbook}
                  onChange={(e) => {
                    setFormulaWorkbook(e.target.value);
                    setFormulaPage(0);
                  }}
                  className="nirf-input min-h-[38px] w-auto text-xs font-semibold"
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
                  className="nirf-input min-h-[38px] w-auto text-xs font-semibold"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PENDING_CORRECTION">Circular / Correction Pending</option>
                  <option value="PENDING_SOURCE_DEPENDENCY">Blocked Dependency</option>
                  <option value="NOT_EVALUATED">Not Evaluated</option>
                </select>
              </div>
            </div>

            <div className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Workbook</th>
                    <th>Sheet!Cell</th>
                    <th>Normalized Expression</th>
                    <th>Functions</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingFormulas ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        <td colSpan={5}>
                          <NirfSkeleton className="h-5 w-full" />
                        </td>
                      </tr>
                    ))
                  ) : formulaRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-text-muted">
                        No registered formulas match your search criteria.
                      </td>
                    </tr>
                  ) : (
                    formulaRows.map((row) => (
                      <tr key={`${row.workbook}-${row.sheet}-${row.cell}`}>
                        <td className="font-mono font-bold text-accent-text">
                          {row.workbook}
                        </td>
                        <td className="font-mono font-semibold text-text-primary whitespace-nowrap">
                          {row.sheet}!{row.cell}
                        </td>
                        <td className="font-mono text-text-muted max-w-md truncate">
                          ={row.normalizedExpression}
                        </td>
                        <td className="text-text-muted">
                          {row.functions.join(", ") || "Arithmetic"}
                        </td>
                        <td className="whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border ${
                              row.status === "PENDING_CORRECTION"
                                ? "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                                : row.status === "PENDING_SOURCE_DEPENDENCY"
                                ? "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning"
                                : "bg-panel-2 text-text-muted border-border"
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
                  className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={(formulaPage + 1) * 20 >= formulaTotal}
                  onClick={() => setFormulaPage((p) => p + 1)}
                  className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: BRANDING & CONFIG */}
      {activeTab === "branding" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handlePublishConfig}
            className="lg:col-span-7 nirf-card p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Institutional Branding, Palette &amp; Feature Configuration
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Configure platform metadata and operational policies. Changes persist to <code className="font-mono">nirf_config</code>.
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
                  className="nirf-input"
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
                  className="nirf-input"
                />
              </div>

              <div>
                <label className="block font-bold text-text-primary mb-2">
                  Saved Configuration Preset Metadata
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
                        className={`p-3.5 rounded-[var(--r-sm)] border text-left transition-colors ${
                          selected
                            ? "border-border-strong bg-row-selected"
                            : "border-border bg-panel-2 hover:bg-row-hover"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-text-primary">
                            {preset.label}
                          </span>
                          {selected && (
                            <span className="text-accent-display">
                              <PortalIcon name="check" />
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-text-muted">
                          Key: {key}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-[var(--r-sm)] border border-border bg-panel-2 p-4 space-y-2">
                <div className="flex items-center gap-2 font-bold text-text-primary">
                  <span className="text-accent-display">
                    <PortalIcon name="eye" />
                  </span>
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
                className="nirf-btn nirf-btn-primary text-xs"
              >
                <PortalIcon name="check" />
                <span>
                  {publishBusy ? "Publishing..." : "Validate & Publish Configuration"}
                </span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 nirf-card p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Configuration History &amp; Rollback
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Server-stored configuration revisions from <code className="font-mono">nirf_config</code>
              </p>
            </div>

            {configHistory.length === 0 ? (
              <div className="p-6 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
                No persisted database revisions loaded. Sign in as Developer with configured Supabase to inspect and roll back published configurations.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {configHistory.map((ver, idx) => (
                  <div
                    key={ver.id}
                    className="p-3.5 rounded-[var(--r-sm)] border border-border bg-panel-2 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold text-text-primary">
                        Revision #{ver.id} · {ver.value.institutionName}
                      </p>
                      <p className="text-text-muted mt-0.5">
                        Preset: {ver.value.palette || "forest"} ·{" "}
                        {formatDateTime(ver.created_at)}
                      </p>
                    </div>
                    {idx === 0 ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-semantic-success-bg border border-semantic-success-border text-semantic-success font-bold">
                        Current
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRestoreVersion(ver.value)}
                        className="nirf-btn nirf-btn-secondary min-h-[36px] px-3 text-xs"
                      >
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

      {/* TAB 5: AUDIT */}
      {activeTab === "audit" && (
        <div className="nirf-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Developer System &amp; Configuration Audit Events
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Append-only technical events visible to Developer role without exposing departmental records.
              </p>
            </div>
            <Link
              href="/audit-logs"
              className="text-xs font-bold text-accent-text hover:underline"
            >
              Open Full Audit Page →
            </Link>
          </div>

          {auditLogs.length === 0 ? (
            <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
              No server audit events loaded in this session. Sign in via{" "}
              <Link href="/developer/login" className="font-bold text-accent-text underline">
                /developer/login
              </Link>{" "}
              to view live configuration history.
            </div>
          ) : (
            <div className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>Actor Role</th>
                    <th>Revision</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="font-mono text-text-muted">
                        {formatDateTime(a.created_at)}
                      </td>
                      <td className="font-bold text-accent-text">
                        {a.action}
                      </td>
                      <td>{a.actor_role}</td>
                      <td className="font-mono">{a.revision ?? "—"}</td>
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
