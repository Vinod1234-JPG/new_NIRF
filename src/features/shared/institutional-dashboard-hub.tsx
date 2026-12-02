"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  usePlatform,
  modules,
  categories,
  categoryById,
} from "@/context/platform-context";
import { roleNames } from "@/features/portal/model";
import { PortalIcon } from "@/components/landing/portal-theme";
import {
  NirfModal,
  NirfSkeleton,
  useChartTokens,
} from "@/components/ui/nirf-ui";

interface InstitutionalDashboardProps {
  mode: "super_admin" | "dean";
}

export function InstitutionalDashboardHub({
  mode,
}: InstitutionalDashboardProps) {
  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    cycles,
    overview,
    auditLogs,
    members,
    refreshWorkspace,
    getScoreStatus,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
    isLoadingData,
  } = usePlatform();

  const chartTokens = useChartTokens();

  const isSuperAdmin = mode === "super_admin";
  const isAuthorizedForView =
    sessionStatus === "authenticated" && member?.role === mode;
  const canMutate = isSuperAdmin && isAuthorizedForView;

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

  const [deptCode, setDeptCode] = useState("");
  const [deptName, setDeptName] = useState("");
  const [cycleName, setCycleName] = useState("");
  const [cycleYear, setCycleYear] = useState("2026");

  const [invName, setInvName] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState<"dean" | "department_admin" | "coordinator">("department_admin");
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

  const [busy, setBusy] = useState(false);

  const moduleStats = modules.map((m) => {
    const moduleCats = categories.filter((c) => c.module === m.code);
    const inputCats = moduleCats.filter(
      (c) => !["guidance", "analytics"].includes(c.view)
    );
    const moduleRows = overview.filter(
      (o) => categoryById(o.category_id)?.module === m.code
    );
    const count = moduleRows.reduce((s, r) => s + Number(r.records || 0), 0);
    const populated = new Set(
      moduleRows.filter((r) => Number(r.records || 0) > 0).map((r) => r.category_id)
    ).size;

    return {
      code: m.code,
      name: m.name,
      weight: m.weight,
      filename: m.filename,
      totalCategories: moduleCats.length,
      inputCategories: inputCats.length,
      populatedCategories: populated,
      records: count,
    };
  });

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "department.create",
          data: { code: deptCode.trim().toUpperCase(), name: deptName.trim() },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create department.");
      setDeptModalOpen(false);
      setDeptCode("");
      setDeptName("");
      setBanner({
        tone: "success",
        text: `Department ${deptCode.toUpperCase()} saved in PostgreSQL.`,
      });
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
          department: invRole === "dean" ? "" : invDept,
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

  const handleExportModule = async (moduleCode: string, filename: string) => {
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
      const body = new FormData();
      body.set("operation", "export");
      body.set("category", firstCat.id);
      const res = await fetch("/api/portal/workbook", { method: "POST", body });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Export rejected.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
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

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      {/* Page Header */}
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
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
              {isSuperAdmin
                ? "· Full Institutional Administration"
                : "· Read-Only Monitoring"}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            {isSuperAdmin
              ? "Institutional NIRF Governance & Analytics"
              : "Dean Academic Quality & Institutional Monitor"}
          </h1>
          <p className="text-sm text-text-muted">
            {isSuperAdmin
              ? "Centralized oversight across all 5 NIRF modules, 36 categories, accounts, and template exports."
              : "Shared institutional analytics, module drill-downs, activity visibility, and official template downloads."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="nirf-btn nirf-btn-secondary text-xs"
          >
            <PortalIcon name="dl" />
            <span>Export Official XLSX</span>
          </button>

          {canMutate && (
            <>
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
                onClick={() => setInviteModalOpen(true)}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                <PortalIcon name="users" />
                <span>Invite Team Member</span>
              </button>
            </>
          )}
        </div>
      </div>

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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="nirf-card border-border-strong bg-panel-2 p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-accent-text">
              Institutional Records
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
            Out of 36 original worksheets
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
              Official NIRF Score
            </span>
            <span className="text-semantic-warning text-lg">
              <PortalIcon name="trophy" />
            </span>
          </div>
          <div className="my-3 font-display text-2xl font-bold text-semantic-warning">
            {scoreStatus.isCalculable && scoreStatus.overallScore !== null
              ? scoreStatus.overallScore
              : "Unavailable"}
          </div>
          <p className="text-xs text-text-muted">
            {scoreStatus.notice || "Requires verified inputs & formulas"}
          </p>
        </div>
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 nirf-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Records by NIRF Module (Actual Scope)
              </h2>
              <p className="text-xs text-text-muted">
                Counts of committed database rows per module — never fabricated scores
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowChartTable(!showChartTable)}
              className="nirf-btn nirf-btn-secondary min-h-[38px] px-3 text-xs self-start"
            >
              <PortalIcon name={showChartTable ? "chart" : "grid"} />
              <span>{showChartTable ? "Bar Chart" : "Data Table"}</span>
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
          ) : totalCommittedRecords === 0 ? (
            <div className="p-10 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted space-y-2">
              <span className="text-2xl text-accent-display inline-flex">
                <PortalIcon name="chart" />
              </span>
              <p>
                No records have been imported or added yet. Open any NIRF module to import XLSX data or add records.
              </p>
            </div>
          ) : showChartTable ? (
            <div className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Title</th>
                    <th>Records</th>
                    <th>Populated Input Sheets</th>
                  </tr>
                </thead>
                <tbody>
                  {moduleStats.map((m) => (
                    <tr key={m.code}>
                      <td className="font-mono font-bold text-accent-text">
                        {m.code}
                      </td>
                      <td className="font-semibold">{m.name}</td>
                      <td className="tabular-nums">{m.records}</td>
                      <td className="tabular-nums">
                        {m.populatedCategories} / {m.inputCategories}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={moduleStats}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={chartTokens.grid}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="code"
                    tick={{ fill: chartTokens.axis, fontSize: 12 }}
                    axisLine={{ stroke: chartTokens.grid }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: chartTokens.axis, fontSize: 12 }}
                    axisLine={{ stroke: chartTokens.grid }}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: chartTokens.tooltipBg,
                      borderColor: chartTokens.tooltipBorder,
                      color: chartTokens.text,
                      borderRadius: "var(--r-sm)",
                      fontSize: "12px",
                    }}
                  />
                  <Bar
                    dataKey="records"
                    fill={chartTokens.colors[0]}
                    radius={[6, 6, 0, 0]}
                    name="Committed Records"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 nirf-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-text-primary">
              5 NIRF Modules Drill-Down
            </h2>
            <Link
              href="/analytics"
              className="text-xs font-bold text-accent-text hover:underline inline-flex items-center gap-1"
            >
              <span>Analytics Center</span>
              <PortalIcon name="arrow" />
            </Link>
          </div>

          <div className="space-y-3">
            {moduleStats.map((m) => (
              <Link
                key={m.code}
                href={`/workbooks/${m.code}`}
                className="block p-3.5 rounded-[var(--r-sm)] border border-border bg-panel-2 hover:border-border-strong hover:shadow-glow transition-all"
              >
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
                      {m.code}
                    </span>
                    <span className="font-bold text-text-primary truncate">
                      {m.name}
                    </span>
                  </div>
                  <span className="font-semibold text-text-muted tabular-nums shrink-0">
                    {m.weight}% wt
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-text-muted tabular-nums">
                  <span>{m.totalCategories} worksheets</span>
                  <span className="font-bold text-accent-text">
                    {isAuthorizedForView ? `${m.records} records` : "Explore →"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Super Admin Team & Department Directory */}
      {isSuperAdmin && isAuthorizedForView && (
        <div className="nirf-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Institutional Memberships ({members.length})
              </h2>
              <p className="text-xs text-text-muted">
                Active Deans, HODs, and Coordinators provisioned via Supabase Auth
              </p>
            </div>
            <button
              type="button"
              onClick={() => setInviteModalOpen(true)}
              className="nirf-btn nirf-btn-primary min-h-[38px] px-3.5 text-xs self-start"
            >
              <PortalIcon name="users" />
              <span>Invite Person</span>
            </button>
          </div>

          {members.length === 0 ? (
            <p className="text-xs text-text-muted py-4">
              No memberships returned yet.
            </p>
          ) : (
            <div className="table-scroll rounded-[var(--r-md)] border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Full Name</th>
                    <th>Role</th>
                    <th>Department</th>
                    <th>Status</th>
                    <th className="text-right">Access</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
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
                        {["dean", "department_admin", "coordinator"].includes(m.role) ? (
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
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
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

        {auditLogs.length === 0 ? (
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
                {auditLogs.slice(0, 8).map((log) => (
                  <tr key={log.id}>
                    <td className="font-mono text-text-muted">
                      {new Date(log.created_at).toLocaleString()}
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

      {/* EXPORT MODAL */}
      <NirfModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Original-Template Excel Export"
        subtitle="Generates original-format .xlsx files preserving immutable masters"
      >
        <div className="space-y-2.5">
          {moduleStats.map((m) => (
            <div
              key={m.code}
              className="p-3.5 rounded-[var(--r-sm)] border border-border bg-panel-2 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-text-primary">
                  {m.code} — {m.name}
                </p>
                <p className="text-xs text-text-muted font-mono truncate">
                  {m.filename}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExportModule(m.code, m.filename)}
                className="nirf-btn nirf-btn-primary min-h-[38px] px-3 text-xs shrink-0"
              >
                Download
              </button>
            </div>
          ))}
        </div>
      </NirfModal>

      {/* ADD DEPARTMENT MODAL */}
      <NirfModal
        open={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        title="Create Institutional Department"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateDepartment} className="space-y-4 text-xs">
          <div>
            <label className="block font-bold mb-1.5 text-text-primary">
              Department Code
            </label>
            <input
              required
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              placeholder="e.g. CSE"
              className="nirf-input uppercase"
            />
          </div>
          <div>
            <label className="block font-bold mb-1.5 text-text-primary">
              Department Name
            </label>
            <input
              required
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="Computer Science and Engineering"
              className="nirf-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => setDeptModalOpen(false)}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              Save Department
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
                    e.target.value as "dean" | "department_admin" | "coordinator"
                  )
                }
                className="nirf-input"
              >
                <option value="department_admin">Department Admin (HOD)</option>
                <option value="coordinator">NIRF Coordinator</option>
                <option value="dean">Dean (Read-Only Institutional)</option>
              </select>
            </div>
            {invRole !== "dean" && (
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
              <input
                type="password"
                minLength={8}
                value={invPassword}
                onChange={(e) => setInvPassword(e.target.value)}
                placeholder="Min 8 chars for instant login, or leave blank for activation link"
                className="nirf-input"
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
              <input
                type="password"
                minLength={8}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Min 8 characters to set password directly"
                className="nirf-input"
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
    </div>
  );
}
