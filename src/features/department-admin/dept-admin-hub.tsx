"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Plus,
  Building2,
  Users,
  Database,
  Layers,
  Lock,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  X,
  UserX,
  FolderPlus,
} from "lucide-react";
import {
  usePlatform,
  categories,
  categoryById,
} from "@/context/platform-context";

export function DepartmentAdminHub() {
  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    overview,
    members,
    assignments,
    auditLogs,
    refreshWorkspace,
    totalCommittedRecords,
  } = usePlatform();

  const isAuthorizedHod =
    sessionStatus === "authenticated" && member?.role === "department_admin";

  const dept = departments.find((d) => d.id === member?.department_id);
  const deptCategories = categories.filter(
    (c) => c.scope === "verified-department-and-category-assignment"
  );
  const deptCoordinators = members.filter((m) => m.role === "coordinator");

  const [inviteOpen, setInviteOpen] = useState(false);
  const [assignMemberId, setAssignMemberId] = useState<string | null>(null);
  const [assignCatId, setAssignCatId] = useState(deptCategories[0]?.id || "");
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
      setBanner({
        tone: "error",
        text: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAssignCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignMemberId || !assignCatId) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assignment.set",
          data: { user_id: assignMemberId, category_id: assignCatId },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Assignment rejected.");
      setAssignMemberId(null);
      setBanner({ tone: "success", text: "Category assigned to coordinator." });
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

  const handleDisableCoordinator = async (userId: string) => {
    if (!window.confirm("Disable this coordinator account? Audit history is preserved.")) return;
    const res = await fetch("/api/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "member.disable",
        data: { user_id: userId },
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner({
        tone: "error",
        text: json.error || "Unable to disable account.",
      });
      return;
    }
    setBanner({ tone: "success", text: "Coordinator account disabled." });
    await refreshWorkspace();
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Banner */}
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 relative overflow-hidden shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200">
                <Building2 className="h-3.5 w-3.5" />
                Department Admin / HOD Portal
              </span>
              {dept && (
                <span className="text-xs font-semibold text-emerald-200">
                  • Locked Scope: {dept.code} ({dept.name})
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {dept ? `${dept.code} Department NIRF Workspace` : "Department Administration Workspace"}
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
              Manage unlimited department NIRF coordinators, assign departmental data categories, import existing datasets, and maintain verified departmental records directly. No human approval gates.
            </p>
          </div>

          {isAuthorizedHod && (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="min-h-[42px] px-5 py-2.5 rounded-xl bg-white text-forest-900 hover:bg-forest-50 font-bold text-xs flex items-center gap-2 shadow-sm shrink-0 self-start"
            >
              <Plus className="h-4 w-4" />
              <span>Add Coordinator</span>
            </button>
          )}
        </div>
      </div>

      {!isAuthorizedHod && (
        <div
          role="status"
          className="donezo-card p-5 bg-semantic-warning-bg/70 border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-amber-950"
        >
          <div className="flex items-start gap-3">
            <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold text-sm">
                {backendConfigured
                  ? "Department Admin / HOD Authentication Required"
                  : "Supabase Backend Environment Not Configured"}
              </p>
              <p className="mt-0.5">
                Sign in at{" "}
                <Link href="/department-admin/login" className="font-bold underline">
                  /department-admin/login
                </Link>{" "}
                to manage your department&apos;s coordinators and records. Cross-department isolation is enforced in PostgreSQL.
              </p>
            </div>
          </div>
          <Link
            href="/department-admin/login"
            className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl bg-forest-800 text-white font-bold text-xs flex items-center gap-1.5"
          >
            <span>HOD Sign In</span>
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
          <button type="button" onClick={() => setBanner(null)} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-forest-800 text-white rounded-3xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-200">
              Department Records
            </span>
            <Database className="h-4 w-4 text-emerald-300" />
          </div>
          <div className="my-2 text-3xl font-extrabold tabular-nums">
            {isAuthorizedHod ? totalCommittedRecords.toLocaleString() : "—"}
          </div>
          <p className="text-xs text-emerald-100/80">
            Owned by your department only
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Department Coordinators
            </span>
            <Users className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-2 text-3xl font-extrabold text-text-primary tabular-nums">
            {isAuthorizedHod ? deptCoordinators.length : "—"}
          </div>
          <p className="text-xs text-text-muted">No fixed account cap</p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Department Input Categories
            </span>
            <Layers className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-2 text-3xl font-extrabold text-text-primary tabular-nums">
            {deptCategories.length}
          </div>
          <p className="text-xs text-text-muted">
            Assignable across coordinators
          </p>
        </div>
      </div>

      {/* Coordinators Table */}
      <div className="donezo-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-text-primary">
              Department NIRF Coordinators
            </h2>
            <p className="text-xs text-text-muted">
              Coordinators inherit your department ID automatically and access only assigned categories
            </p>
          </div>
          {isAuthorizedHod && (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-forest-800 text-white font-bold text-xs flex items-center gap-1"
            >
              <Plus className="h-3.5 w-3.5" />
              Invite Coordinator
            </button>
          )}
        </div>

        {!isAuthorizedHod ? (
          <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
            Sign in as Department Admin / HOD to manage department coordinators.
          </div>
        ) : deptCoordinators.length === 0 ? (
          <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
            No coordinators provisioned for your department yet. Invite coordinators to begin distributed data collection.
          </div>
        ) : (
          <div className="table-scroll rounded-2xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                <tr>
                  <th className="py-3 px-4">Coordinator</th>
                  <th className="py-3 px-4">Assigned Categories</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {deptCoordinators.map((c) => {
                  const userAssignments = assignments.filter(
                    (a) => a.user_id === c.user_id
                  );
                  return (
                    <tr key={c.user_id}>
                      <td className="py-3 px-4 font-bold text-text-primary">
                        {c.full_name}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {userAssignments.length === 0 ? (
                            <span className="text-text-muted">None assigned</span>
                          ) : (
                            userAssignments.map((a) => (
                              <span
                                key={a.category_id}
                                className="px-2 py-0.5 rounded bg-forest-50 text-forest-800 font-semibold"
                              >
                                {categoryById(a.category_id)?.name || a.category_id}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            c.is_active
                              ? "bg-semantic-success-bg text-semantic-success"
                              : "bg-semantic-error-bg text-semantic-error"
                          }`}
                        >
                          {c.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setAssignMemberId(c.user_id)}
                          className="text-forest-800 font-bold hover:underline inline-flex items-center gap-1"
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          Assign Category
                        </button>
                        {c.is_active && (
                          <button
                            type="button"
                            onClick={() => void handleDisableCoordinator(c.user_id)}
                            className="text-semantic-error font-bold hover:underline inline-flex items-center gap-1"
                          >
                            <UserX className="h-3.5 w-3.5" />
                            Disable
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Department Categories Grid */}
      <div className="donezo-card p-6 space-y-4">
        <div>
          <h2 className="text-base font-extrabold text-text-primary">
            Departmental Source Categories ({deptCategories.length})
          </h2>
          <p className="text-xs text-text-muted">
            Click any category to import XLSX, view department records, or add/edit rows via structured forms
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {deptCategories.map((cat) => {
            const count = overview
              .filter((o) => o.category_id === cat.id)
              .reduce((s, o) => s + Number(o.records || 0), 0);
            return (
              <Link
                key={cat.id}
                href={`/workbooks/${cat.module}?category=${encodeURIComponent(cat.id)}`}
                className="donezo-card donezo-card-hover p-4 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-forest-50 text-forest-800">
                      {cat.module}
                    </span>
                    <span className="text-xs font-bold text-text-muted tabular-nums">
                      {isAuthorizedHod ? `${count} records` : "Open"}
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-text-primary">
                    {cat.name}
                  </h3>
                  <p className="text-xs text-text-muted mt-1 line-clamp-2">
                    {cat.description}
                  </p>
                </div>
                <div className="pt-3 mt-3 border-t border-border flex items-center justify-between text-xs font-bold text-forest-800">
                  <span>{cat.fields.filter((f) => !f.computed).length} source fields</span>
                  <ArrowUpRight className="h-4 w-4" />
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Department Activity Summary */}
      <div className="donezo-card p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-text-primary">
            Recent Department Activity
          </h2>
          <Link href="/audit-logs" className="text-xs font-bold text-forest-800 hover:underline">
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
          <div className="table-scroll rounded-2xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                <tr>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {auditLogs.slice(0, 6).map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4 font-mono text-text-muted">
                      {new Date(a.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-forest-800">
                      {a.action}
                    </td>
                    <td className="py-2.5 px-4">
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
      {inviteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Invite department coordinator"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border">
            <h3 className="text-base font-extrabold text-text-primary mb-1">
              Invite Department NIRF Coordinator
            </h3>
            <p className="text-xs text-text-muted mb-4">
              Department is automatically locked to your HOD membership ({dept?.code}).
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
                    Coordinator account provisioned!
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    Supabase email delivery limit was reached, so a direct one-time activation link was generated. Share this link with the coordinator to set their password:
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
                      setInviteOpen(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
            <form onSubmit={handleInviteCoordinator} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold mb-1">Coordinator Full Name</label>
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
                <label className="block font-bold mb-1">
                  Option: Set Password Directly (Instant Login)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={invPassword}
                  onChange={(e) => setInvPassword(e.target.value)}
                  placeholder="Min 8 chars for instant login, or leave blank for link"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border"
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
                    ? "Create Active Coordinator"
                    : "Send Invitation"}
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}

      {/* ASSIGN CATEGORY MODAL */}
      {assignMemberId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Assign data category"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-surface rounded-3xl p-6 sm:p-8 shadow-2xl border border-border">
            <h3 className="text-base font-extrabold text-text-primary mb-3">
              Assign Departmental Category
            </h3>
            <form onSubmit={handleAssignCategory} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold mb-1">Source Category</label>
                <select
                  required
                  value={assignCatId}
                  onChange={(e) => setAssignCatId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-border bg-surface"
                >
                  {deptCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.module} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setAssignMemberId(null)}
                  className="px-4 py-2 rounded-xl border border-border font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-forest-800 text-white font-bold"
                >
                  Save Assignment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
