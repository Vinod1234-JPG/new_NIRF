"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  GraduationCap,
  Plus,
  Download,
  Building2,
  Users,
  Database,
  Layers,
  CalendarDays,
  BarChart3,
  Table as TableIcon,
  Lock,
  AlertCircle,
  CheckCircle2,
  X,
  ArrowUpRight,
  Info,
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
import {
  usePlatform,
  modules,
  categories,
  categoryById,
} from "@/context/platform-context";
import { roleNames } from "@/features/portal/model";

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
  } = usePlatform();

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

  // Modals (Super Admin only + Export for both)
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

  // Module stats derived purely from live backend `overview`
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
      setBanner({
        tone: "error",
        text: msg,
      });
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
    <div className="space-y-6 pb-12">
      {/* Top Banner */}
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 relative overflow-hidden shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200">
                {isSuperAdmin ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <GraduationCap className="h-3.5 w-3.5" />
                )}
                {isSuperAdmin
                  ? "Super Admin Institutional Portal"
                  : "Dean Institutional Monitoring Portal"}
              </span>
              <span className="text-xs font-semibold text-emerald-200">
                {isSuperAdmin
                  ? "• Full Institutional Administration"
                  : "• Read-Only Monitoring (Matches Super Admin Readings)"}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {isSuperAdmin
                ? "Institutional NIRF Governance & Analytics"
                : "Dean Academic Quality & Institutional Monitor"}
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
              {isSuperAdmin
                ? "Centralized oversight across all 5 NIRF modules and 36 categories. Authorized data persists directly into Supabase PostgreSQL with immutable audit logging."
                : "Shared institutional analytics, department comparisons, category drill-downs, activity visibility, and official template downloads."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-700 text-white font-bold text-xs flex items-center gap-2 border border-emerald-400/20 transition-colors"
            >
              <Download className="h-4 w-4 text-emerald-300" />
              <span>Export Official XLSX</span>
            </button>

            {canMutate && (
              <>
                <button
                  type="button"
                  onClick={() => setDeptModalOpen(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-700 text-white font-bold text-xs flex items-center gap-2 border border-emerald-400/20 transition-colors"
                >
                  <Plus className="h-4 w-4 text-emerald-300" />
                  <span>Add Department</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInviteModalOpen(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white text-forest-900 hover:bg-forest-50 font-bold text-xs flex items-center gap-2 shadow-sm transition-colors"
                >
                  <Users className="h-4 w-4" />
                  <span>Invite Team Member</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Authentication / Empty Notice when unauthenticated */}
      {!isAuthorizedForView && (
        <div
          role="status"
          className="donezo-card p-5 bg-semantic-warning-bg/70 border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-amber-950"
        >
          <div className="flex items-start gap-3">
            <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold text-sm">
                {backendConfigured
                  ? `Sign in required for ${isSuperAdmin ? "Super Admin" : "Dean"} institutional data`
                  : "Supabase Backend Environment Not Configured"}
              </p>
              <p className="mt-0.5 text-amber-900/90">
                No hardcoded demo counts or fake metrics are shown. Sign in through{" "}
                <Link
                  href={isSuperAdmin ? "/super-admin/login" : "/dean/login"}
                  className="font-bold underline"
                >
                  /{isSuperAdmin ? "super-admin" : "dean"}/login
                </Link>{" "}
                once your Supabase credentials and migrations are applied.
              </p>
            </div>
          </div>
          <Link
            href={isSuperAdmin ? "/super-admin/login" : "/dean/login"}
            className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-bold text-xs flex items-center gap-1.5"
          >
            <span>Portal Sign In</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {banner && (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          className={`donezo-card p-4 text-xs font-semibold flex items-center justify-between ${
            banner.tone === "success"
              ? "bg-semantic-success-bg border-emerald-300 text-semantic-success"
              : "bg-semantic-error-bg border-rose-300 text-semantic-error"
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} aria-label="Close alert">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 4 Donezo KPI Cards (Zero fake metrics!) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-forest-800 text-white rounded-3xl p-5 flex flex-col justify-between shadow-sm">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-emerald-200">
              Institutional Records
            </span>
            <Database className="h-4 w-4 text-emerald-300" />
          </div>
          <div className="my-3 text-4xl font-extrabold tabular-nums">
            {isAuthorizedForView ? totalCommittedRecords.toLocaleString() : "—"}
          </div>
          <p className="text-xs text-emerald-100/80">
            {isAuthorizedForView
              ? totalCommittedRecords === 0
                ? "Empty database — import or add records"
                : "Verified records across active scope"
              : "Sign in to load database metrics"}
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-text-muted">
              Categories Covered
            </span>
            <Layers className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-3 text-4xl font-extrabold text-text-primary tabular-nums">
            {isAuthorizedForView
              ? `${coveredCategoriesCount}/${totalInputCategoriesCount}`
              : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Out of 36 original worksheets
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-text-muted">
              Departments &amp; Cycles
            </span>
            <Building2 className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-3 text-4xl font-extrabold text-text-primary tabular-nums">
            {isAuthorizedForView
              ? `${departments.length} • ${cycles.length}`
              : "—"}
          </div>
          <div className="flex items-center justify-between text-xs text-text-muted">
            <span>Departments / Cycles</span>
            {canMutate && (
              <button
                type="button"
                onClick={() => setCycleModalOpen(true)}
                className="font-bold text-forest-800 hover:underline flex items-center gap-0.5"
              >
                <CalendarDays className="h-3 w-3" />
                + Cycle
              </button>
            )}
          </div>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <span className="text-xs font-bold text-text-muted">
              Official NIRF Score
            </span>
            <Info className="h-4 w-4 text-semantic-warning" />
          </div>
          <div className="my-3 text-2xl font-extrabold text-semantic-warning">
            {scoreStatus.isCalculable && scoreStatus.overallScore !== null
              ? scoreStatus.overallScore
              : "Unavailable"}
          </div>
          <p className="text-xs text-text-muted">
            {scoreStatus.notice || "Requires verified inputs & formulas"}
          </p>
        </div>
      </div>

      {/* Analytics Row: Module Record Coverage Chart + Module List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 donezo-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-text-primary">
                Records by NIRF Module (Actual Scope)
              </h2>
              <p className="text-xs text-text-muted">
                Counts of committed database rows per module — never fabricated scores
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowChartTable(!showChartTable)}
              className="px-3 py-1.5 rounded-xl border border-border text-xs font-bold text-text-secondary hover:bg-canvas flex items-center gap-1.5 self-start"
            >
              <TableIcon className="h-3.5 w-3.5" />
              <span>{showChartTable ? "Bar Chart" : "Data Table"}</span>
            </button>
          </div>

          {!isAuthorizedForView ? (
            <div className="p-10 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
              <BarChart3 className="h-7 w-7 mx-auto mb-2 text-text-muted" />
              Sign in as {isSuperAdmin ? "Super Admin" : "Dean"} to visualize real database coverage.
            </div>
          ) : totalCommittedRecords === 0 ? (
            <div className="p-10 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
              <BarChart3 className="h-7 w-7 mx-auto mb-2 text-text-muted" />
              No records have been imported or added yet. Open any NIRF module below to import XLSX data or add records.
            </div>
          ) : showChartTable ? (
            <div className="table-scroll rounded-2xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas border-b border-border font-bold text-text-muted">
                  <tr>
                    <th className="py-2.5 px-4">Module</th>
                    <th className="py-2.5 px-4">Title</th>
                    <th className="py-2.5 px-4">Records</th>
                    <th className="py-2.5 px-4">Populated Input Sheets</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {moduleStats.map((m) => (
                    <tr key={m.code}>
                      <td className="py-2.5 px-4 font-mono font-bold text-forest-800">
                        {m.code}
                      </td>
                      <td className="py-2.5 px-4 font-semibold">{m.name}</td>
                      <td className="py-2.5 px-4 tabular-nums">{m.records}</td>
                      <td className="py-2.5 px-4 tabular-nums">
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
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE9" vertical={false} />
                  <XAxis dataKey="code" tick={{ fill: "#4B5565", fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: "#4B5565", fontSize: 12 }} />
                  <Tooltip />
                  <Bar
                    dataKey="records"
                    fill="var(--brand-800)"
                    radius={[6, 6, 0, 0]}
                    name="Committed Records"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 donezo-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-text-primary">
              5 NIRF Modules Drill-Down
            </h2>
            <Link
              href="/analytics"
              className="text-xs font-bold text-forest-800 hover:underline flex items-center gap-0.5"
            >
              Analytics Center
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="space-y-3">
            {moduleStats.map((m) => (
              <Link
                key={m.code}
                href={`/workbooks/${m.code}`}
                className="block p-3.5 rounded-2xl border border-border hover:border-forest-500 bg-canvas/40 hover:bg-forest-50/40 transition-colors"
              >
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-bold px-2 py-0.5 rounded bg-forest-800 text-white">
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
                  <span className="font-bold text-forest-800">
                    {isAuthorizedForView ? `${m.records} records` : "Explore →"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Super Admin Team & Department Directory OR Dean Audit Read View */}
      {isSuperAdmin && isAuthorizedForView && (
        <div className="donezo-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-text-primary">
                Institutional Memberships ({members.length})
              </h2>
              <p className="text-xs text-text-muted">
                Active Deans, HODs, and Coordinators provisioned via Supabase Auth
              </p>
            </div>
            <button
              type="button"
              onClick={() => setInviteModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold flex items-center gap-1.5 self-start"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Invite Person</span>
            </button>
          </div>

          {members.length === 0 ? (
            <p className="text-xs text-text-muted py-4">
              No memberships returned yet.
            </p>
          ) : (
            <div className="table-scroll rounded-2xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                  <tr>
                    <th className="py-3 px-4">Full Name</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {members.map((m) => (
                    <tr key={m.user_id}>
                      <td className="py-2.5 px-4 font-bold text-text-primary">
                        {m.full_name}
                      </td>
                      <td className="py-2.5 px-4">{roleNames[m.role]}</td>
                      <td className="py-2.5 px-4 font-mono">
                        {departments.find((d) => d.id === m.department_id)
                          ?.code || "Institutional"}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            m.is_active
                              ? "bg-semantic-success-bg text-semantic-success"
                              : "bg-semantic-error-bg text-semantic-error"
                          }`}
                        >
                          {m.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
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
                            className="px-2.5 py-1 rounded-lg border border-border hover:bg-forest-50 text-forest-800 font-bold transition-colors"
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

      {/* Recent Server Activity Table (Shared Institutional Visibility) */}
      <div className="donezo-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-text-primary">
              Recent Institutional Audit Events
            </h2>
            <p className="text-xs text-text-muted">
              Server-generated append-only trail of imports, record mutations, and exports
            </p>
          </div>
          <Link
            href="/audit-logs"
            className="text-xs font-bold text-forest-800 hover:underline"
          >
            Full Audit Trail →
          </Link>
        </div>

        {auditLogs.length === 0 ? (
          <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
            {isAuthorizedForView
              ? "No audit events recorded for the selected filters yet."
              : "Sign in to view institutional activity logs."}
          </div>
        ) : (
          <div className="table-scroll rounded-2xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {auditLogs.slice(0, 8).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-text-muted">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-forest-800">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4">{log.actor_role}</td>
                    <td className="py-2.5 px-4">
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
      {exportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Export official Excel workbooks"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-lg bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-extrabold text-text-primary">
                  Original-Template Excel Export
                </h3>
                <p className="text-xs text-text-muted">
                  Generates original-format .xlsx files preserving immutable masters
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                aria-label="Close export dialog"
              >
                <X className="h-5 w-5 text-text-muted" />
              </button>
            </div>
            <div className="space-y-2.5">
              {moduleStats.map((m) => (
                <div
                  key={m.code}
                  className="p-3.5 rounded-2xl border border-border bg-canvas/40 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-text-primary">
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
                    className="shrink-0 px-3 py-1.5 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold"
                  >
                    Download
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ADD DEPARTMENT MODAL (Super Admin only) */}
      {deptModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add department"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border">
            <h3 className="text-base font-extrabold text-text-primary mb-4">
              Create Institutional Department
            </h3>
            <form onSubmit={handleCreateDepartment} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold mb-1">Department Code</label>
                <input
                  required
                  value={deptCode}
                  onChange={(e) => setDeptCode(e.target.value)}
                  placeholder="e.g. CSE"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border uppercase"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Department Name</label>
                <input
                  required
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder="Computer Science and Engineering"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setDeptModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold"
                >
                  Save Department
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE CYCLE MODAL (Super Admin only) */}
      {cycleModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create assessment cycle"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border">
            <h3 className="text-base font-extrabold text-text-primary mb-4">
              Create Assessment Cycle
            </h3>
            <form onSubmit={handleCreateCycle} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold mb-1">Cycle Name</label>
                <input
                  required
                  value={cycleName}
                  onChange={(e) => setCycleName(e.target.value)}
                  placeholder="e.g. NIRF 2026 Engineering Cycle"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Reporting Year</label>
                <input
                  type="number"
                  required
                  min={2000}
                  max={2200}
                  value={cycleYear}
                  onChange={(e) => setCycleYear(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setCycleModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold"
                >
                  Save Cycle
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INVITE USER MODAL (Super Admin only) */}
      {inviteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Invite user"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border">
            <h3 className="text-base font-extrabold text-text-primary mb-2">
              Invite Institutional Account
            </h3>
            <p className="text-xs text-text-muted mb-4">
              Activation links are generated via Supabase Auth. Passwords are never emailed.
            </p>
            {inviteError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {inviteError}
              </div>
            )}
            {activationLink ? (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 space-y-2">
                  <p className="font-bold">
                    Account provisioned successfully!
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    Supabase email delivery rate limit was reached, so a direct one-time activation link has been generated. Open or share this link with the user so they can set their password:
                  </p>
                  <input
                    readOnly
                    value={activationLink}
                    onClick={(e) => e.currentTarget.select()}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-border">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(activationLink);
                    }}
                    className="px-4 py-2 rounded-xl border border-border font-bold hover:bg-surface-subtle"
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
                    className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
            <form onSubmit={handleInviteMember} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold mb-1">Full Name</label>
                <input
                  required
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Institutional Email</label>
                <input
                  type="email"
                  required
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Role</label>
                <select
                  value={invRole}
                  onChange={(e) =>
                    setInvRole(
                      e.target.value as "dean" | "department_admin" | "coordinator"
                    )
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface"
                >
                  <option value="department_admin">Department Admin (HOD)</option>
                  <option value="coordinator">NIRF Coordinator</option>
                  <option value="dean">Dean (Read-Only Institutional)</option>
                </select>
              </div>
              {invRole !== "dean" && (
                <div>
                  <label className="block font-bold mb-1">Department</label>
                  <select
                    required
                    value={invDept}
                    onChange={(e) => setInvDept(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface"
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
                <label className="block font-bold mb-1">
                  Option: Set Password Directly (Instant Login)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={invPassword}
                  onChange={(e) => setInvPassword(e.target.value)}
                  placeholder="Min 8 chars for instant login, or leave blank for activation link"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
                />
                <p className="text-[11px] text-text-muted mt-1">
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
                  className="px-4 py-2 rounded-xl border border-border font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold disabled:opacity-50"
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
          </div>
        </div>
      )}

      {/* RESET ACCESS / PASSWORD MODAL (Super Admin) */}
      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reset account access"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border">
            <h3 className="text-base font-extrabold text-text-primary mb-1">
              Reset Access — {resetTarget.full_name}
            </h3>
            <p className="text-xs text-text-muted mb-4">
              Set a new password directly for immediate sign-in, or leave blank to generate a one-time Supabase recovery link.
            </p>
            {resetError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {resetError}
              </div>
            )}
            {resetResult ? (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 space-y-2">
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
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800"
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
                      className="px-4 py-2 rounded-xl border border-border font-bold hover:bg-surface-subtle"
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
                    className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleResetAccess} className="space-y-4 text-xs">
                <div>
                  <label className="block font-bold mb-1">
                    New Password (Optional — Leave blank for Recovery Link)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="Min 8 characters to set password directly"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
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
                    className="px-4 py-2 rounded-xl border border-border font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold disabled:opacity-50"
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
          </div>
        </div>
      )}
    </div>
  );
}
