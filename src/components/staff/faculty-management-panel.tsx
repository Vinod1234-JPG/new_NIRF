"use client";

import React, { useMemo, useState } from "react";
import { usePlatform } from "@/context/platform-context";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { PortalIcon } from "@/components/landing/portal-theme";
import { NirfModal } from "@/components/ui/nirf-ui";
import {
  buildRecordCountByCategoryMap,
  getCategoryUpdateStatus,
  getCoordinatorUpdateStatus,
  isWritableWorksheetCategory,
  updateStatusText,
} from "@/features/portal/update-status";
import {
  UpdateStatusBadge,
  UpdateStatusLegend,
  updatePillClass,
} from "@/components/ui/update-status-badge";

interface FacultyManagementPanelProps {
  actorRole: "coordinator" | "department_admin";
}

function generateStrongFacultyPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "@#$%&*!";
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = 0; i < 10; i++) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function FacultyManagementPanel({ actorRole }: FacultyManagementPanelProps) {
  const {
    sessionStatus,
    member,
    members,
    departments,
    cycles,
    activeCycleId,
    overview,
    assignments,
    modules,
    categories,
    categoryById,
    refreshWorkspace,
  } = usePlatform();

  const isAuthorized =
    sessionStatus === "authenticated" &&
    (member?.role === "coordinator" || member?.role === "department_admin");

  const dept = departments.find((d) => d.id === member?.department_id);
  const activeCycleName = cycles.find((c) => c.id === activeCycleId)?.name;

  const myAssignedSet = useMemo(() => {
    if (!member) return new Set<string>();
    return new Set(
      assignments.filter((a) => a.user_id === member.user_id).map((a) => a.category_id)
    );
  }, [assignments, member]);

  const assignableCategories = useMemo(() => {
    return categories.filter((c) => {
      if (
        c.scope !== "verified-department-and-category-assignment" ||
        !isWritableWorksheetCategory(c) ||
        isCalculationSheet(c) // filled by the portal
      ) {
        return false;
      }
      if (actorRole === "coordinator" && member?.role === "coordinator") {
        return myAssignedSet.has(c.id);
      }
      return true;
    });
  }, [categories, actorRole, member?.role, myAssignedSet]);

  const deptFaculty = useMemo(
    () =>
      members.filter(
        (m) =>
          m.role === "faculty" &&
          (!member?.department_id || m.department_id === member.department_id)
      ),
    [members, member?.department_id]
  );

  const countsByCategory = useMemo(
    () => buildRecordCountByCategoryMap(overview, member?.department_id),
    [overview, member?.department_id]
  );

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  /** Who already has each sheet. One sheet can be with only one Faculty member. */
  const holdersByCategory = useMemo(() => {
    const names = new Map(deptFaculty.map((f) => [f.user_id, f.full_name]));
    const map = new Map<string, Array<{ userId: string; name: string }>>();
    for (const a of assignments) {
      const name = names.get(a.user_id);
      if (name === undefined) continue;
      map.set(a.category_id, [...(map.get(a.category_id) || []), { userId: a.user_id, name }]);
    }
    return map;
  }, [assignments, deptFaculty]);
  const otherHolder = (categoryId: string, facultyUserId?: string | null) =>
    holdersByCategory.get(categoryId)?.find((h) => h.userId !== facultyUserId)?.name;
  /** Given to two or more people before this rule existed. */
  const sharedSheets = assignableCategories.filter((c) => (holdersByCategory.get(c.id)?.length || 0) > 1);

  // Provisioning modal state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invName, setInvName] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invPassword, setInvPassword] = useState("");
  const [invCatIds, setInvCatIds] = useState<string[]>([]);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    fullName: string;
    email: string;
    password?: string;
    activationLink?: string;
    loginPath: string;
    message: string;
  } | null>(null);

  // Sheet unlock / assignment modal state
  const [assignMemberId, setAssignMemberId] = useState<string | null>(null);
  const [assignCatIds, setAssignCatIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState("");

  // Reset password / link modal state
  const [resetTarget, setResetTarget] = useState<{
    userId: string;
    fullName: string;
  } | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetResult, setResetResult] = useState<{
    password?: string;
    actionLink?: string;
    loginUrl: string;
    message: string;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [toggleBusyId, setToggleBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; text: string } | null>(
    null
  );
  const [copiedFlag, setCopiedFlag] = useState(false);

  const freeForNew = assignableCategories.filter((c) => !otherHolder(c.id));

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFlag(true);
      window.setTimeout(() => setCopiedFlag(false), 2000);
    } catch {
      setBanner({ tone: "error", text: "Copy to clipboard was blocked by the browser." });
    }
  };

  const openInviteModal = () => {
    setInviteError(null);
    setCreatedResult(null);
    setInvName("");
    setInvEmail("");
    setInvPassword("");
    setInvCatIds([]);
    setInviteOpen(true);
  };

  const handleInviteFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    if (!invName.trim() || !invEmail.trim()) {
      setInviteError("Full Name and Email are required.");
      return;
    }
    if (invPassword.trim() && invPassword.trim().length < 8) {
      setInviteError("Initial password must be at least 8 characters.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: invName.trim(),
          email: invEmail.trim(),
          role: "faculty",
          department: member?.department_id || "",
          password: invPassword.trim() || undefined,
          categoryIds: actorRole === "coordinator" ? invCatIds : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInviteError(data.error || "Unable to create Faculty account.");
        return;
      }

      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const loginPath = data.loginPath || "/faculty/login";
      const unlockedCount = Number(data.autoUnlockedCount || 0);
      const unlockSummary =
        unlockedCount > 0
          ? ` ${unlockedCount} selected Excel sheet(s) were unlocked for this Faculty account.`
          : actorRole === "coordinator" && assignableCategories.length === 0
          ? " Note: Your Coordinator account currently has 0 assigned Excel sheets, so ask your HOD/Super Admin to assign categories first, then click Unlock Sheets."
          : " No sheets were unlocked yet. Click \"Unlock Sheets\" in the table below to grant Excel worksheet access.";

      setCreatedResult({
        fullName: invName.trim(),
        email: data.email || invEmail.trim().toLowerCase(),
        password: invPassword.trim() || undefined,
        activationLink: data.activationLink || data.actionLink || undefined,
        loginPath: `${origin}${loginPath}`,
        message:
          data.message ||
          `Faculty account created.${unlockSummary}`,
      });
      setBanner({
        tone: "success",
        text: `Faculty account created for ${invName.trim()}.${unlockSummary}`,
      });
      await refreshWorkspace();
    } catch {
      setInviteError("Network error while creating Faculty account.");
    } finally {
      setBusy(false);
    }
  };

  const openAssignModal = (facultyUserId: string) => {
    const assignableSet = new Set(assignableCategories.map((c) => c.id));
    const current = assignments
      .filter((a) => a.user_id === facultyUserId && assignableSet.has(a.category_id))
      .map((a) => a.category_id);
    setAssignMemberId(facultyUserId);
    setAssignCatIds(current);
    setAssignSearch("");
  };

  const handleSaveAssignments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignMemberId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assignment.sync",
          data: {
            user_id: assignMemberId,
            category_ids: assignCatIds,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ tone: "error", text: data.error || "Failed to update unlocked sheets." });
        return;
      }
      const targetName =
        deptFaculty.find((f) => f.user_id === assignMemberId)?.full_name || "Faculty";
      setBanner({
        tone: "success",
        text: `Unlocked ${assignCatIds.length} Excel worksheet${
          assignCatIds.length === 1 ? "" : "s"
        } for ${targetName}.`,
      });
      setAssignMemberId(null);
      await refreshWorkspace();
    } catch {
      setBanner({ tone: "error", text: "Network error while updating Faculty worksheets." });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (
    userId: string,
    fullName: string,
    currentlyActive: boolean
  ) => {
    setToggleBusyId(userId);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: currentlyActive ? "member.disable" : "member.enable",
          data: { user_id: userId },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ tone: "error", text: data.error || "Failed to update Faculty status." });
        return;
      }
      setBanner({
        tone: "success",
        text: currentlyActive
          ? `${fullName} has been disabled and can no longer access Faculty worksheets.`
          : `${fullName} has been re-enabled.`,
      });
      await refreshWorkspace();
    } catch {
      setBanner({ tone: "error", text: "Network error while toggling Faculty status." });
    } finally {
      setToggleBusyId(null);
    }
  };

  const handleResetFacultyAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPassword.trim() && resetPassword.trim().length < 10) {
      setBanner({ tone: "error", text: "New password must be at least 10 characters." });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset-access",
          userId: resetTarget.userId,
          password: resetPassword.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ tone: "error", text: data.error || "Failed to reset Faculty credentials." });
        return;
      }
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      setResetResult({
        password: resetPassword.trim() || undefined,
        actionLink: data.activationLink || data.actionLink || undefined,
        loginUrl: `${origin}/faculty/login`,
        message: data.message || "Faculty credentials updated.",
      });
    } catch {
      setBanner({ tone: "error", text: "Network error resetting Faculty access." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nirf-card p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Department Faculty Accounts ({isAuthorized ? deptFaculty.length : "—"})
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-panel-2 border border-border text-[11px] font-semibold text-text-muted">
              {dept?.code || "Department"} · Sheet Upload &amp; Entry Access
            </span>
          </div>
          <p className="text-xs text-text-muted">
            {actorRole === "coordinator"
              ? "Create department Faculty accounts and unlock specific Excel sheets from your assigned worksheets so Faculty can enter or upload records."
              : "View all department Faculty created by you or Coordinators, unlock department Excel sheets, reset passwords, or disable accounts."}
          </p>
          <UpdateStatusLegend cycleName={activeCycleName} />
        </div>

        {isAuthorized && (
          <button
            type="button"
            onClick={openInviteModal}
            className="nirf-btn nirf-btn-primary text-xs shrink-0"
          >
            <PortalIcon name="users" />
            <span>Add Faculty</span>
          </button>
        )}
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 p-3.5 rounded-[var(--r-md)] border text-xs font-medium ${
            banner.tone === "success"
              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-70 hover:opacity-100 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {isAuthorized && sharedSheets.length > 0 && (
        <div role="note" className="p-3 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg text-xs text-text-primary space-y-1">
          <p className="font-semibold">
            These sheets are with more than one Faculty member. Open Unlock Sheets and keep each with one person. No data is lost.
          </p>
          <ul className="list-disc pl-5">
            {sharedSheets.map((c) => (
              <li key={c.id}>
                {c.module} · {c.name}: {holdersByCategory.get(c.id)!.map((h) => h.name).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isAuthorized ? (
        <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
          Sign in as Coordinator or Department Admin (HOD) to manage department Faculty.
        </div>
      ) : deptFaculty.length === 0 ? (
        <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted space-y-2">
          <p>
            No Faculty accounts provisioned for {dept?.code || "your department"} yet.
          </p>
          <p className="text-[11px]">
            Click <strong>+ Add Faculty</strong> above to create a Faculty login and unlock specific Excel sheets for them.
          </p>
        </div>
      ) : (
        <div className="table-scroll rounded-[var(--r-md)] border border-border">
          <table className="nirf-table">
            <thead>
              <tr>
                <th>Faculty Member</th>
                <th>Created By</th>
                <th>Unlocked Excel Sheets</th>
                <th>Update Status</th>
                <th>Account</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {deptFaculty.map((f) => {
                const userAssignments = assignments.filter(
                  (a) => {
                    const cat = categoryMap.get(a.category_id);
                    return a.user_id === f.user_id && Boolean(cat) && !isCalculationSheet(cat!);
                  }
                );
                const facultyStatus = getCoordinatorUpdateStatus(
                  userAssignments.map((a) => a.category_id),
                  categoryMap,
                  countsByCategory
                );
                return (
                  <tr key={f.user_id}>
                    <td className="font-bold text-text-primary">{f.full_name}</td>
                    <td className="text-xs text-text-secondary whitespace-nowrap">
                      {!f.created_by
                        ? "Not recorded"
                        : f.created_by === member?.user_id
                        ? "You"
                        : (() => {
                            const creator = members.find((m) => m.user_id === f.created_by);
                            if (!creator) return "Not recorded";
                            const roleLabel =
                              creator.role === "coordinator"
                                ? "Coordinator"
                                : creator.role === "department_admin"
                                ? "HOD"
                                : creator.role === "dean"
                                ? "Dean"
                                : "Super Admin";
                            return `${creator.full_name} (${roleLabel})`;
                          })()}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {userAssignments.length === 0 ? (
                          <span className="px-2 py-0.5 rounded border border-semantic-error-border bg-semantic-error-bg text-semantic-error font-semibold text-xs">
                            Locked (No sheets unlocked)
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
                                <span className="font-mono text-[10px] opacity-85">
                                  ({catStatus.recordCount})
                                </span>
                              </span>
                            );
                          })
                        )}
                      </div>
                    </td>
                    <td>
                      <UpdateStatusBadge
                        status={facultyStatus}
                        showCounts
                        noun="sheets"
                        unassignedLabel="Locked"
                      />
                    </td>
                    <td>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                          f.is_active
                            ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                            : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                        }`}
                      >
                        <PortalIcon name={f.is_active ? "check" : "lock"} />
                        <span>{f.is_active ? "Active" : "Disabled"}</span>
                      </span>
                    </td>
                    <td className="text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openAssignModal(f.user_id)}
                        className="text-accent-text font-bold hover:underline inline-flex items-center gap-1"
                      >
                        <PortalIcon name="grid" />
                        <span>Unlock Sheets</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget({ userId: f.user_id, fullName: f.full_name });
                          setResetPassword("");
                          setResetResult(null);
                        }}
                        className="text-text-secondary font-bold hover:underline inline-flex items-center gap-1"
                      >
                        <PortalIcon name="lock" />
                        <span>Reset Password</span>
                      </button>
                      <button
                        type="button"
                        disabled={toggleBusyId === f.user_id}
                        onClick={() =>
                          void handleToggleActive(f.user_id, f.full_name, f.is_active)
                        }
                        className={`${
                          f.is_active ? "text-semantic-error" : "text-semantic-info"
                        } font-bold hover:underline inline-flex items-center gap-1 disabled:opacity-50`}
                      >
                        <PortalIcon name={f.is_active ? "lock" : "check"} />
                        <span>
                          {toggleBusyId === f.user_id
                            ? f.is_active
                              ? "Disabling..."
                              : "Enabling..."
                            : f.is_active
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

      {/* ADD FACULTY MODAL */}
      <NirfModal
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setCreatedResult(null);
        }}
        title="Create Department Faculty Account"
        subtitle={`Locked to ${dept?.code || "your department"} · Login portal: /faculty/login`}
      >
        {createdResult ? (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-[var(--r-md)] border border-semantic-success-border bg-semantic-success-bg text-semantic-success font-medium">
              {createdResult.message}
            </div>
            <div className="p-4 rounded-[var(--r-md)] border border-border bg-panel-2 space-y-2">
              <p className="font-bold text-text-primary text-xs">
                Faculty Login Credentials
              </p>
              <div className="grid grid-cols-1 gap-1.5 font-mono text-[11px] text-text-secondary">
                <div>
                  <span className="font-semibold text-text-muted">Portal URL: </span>
                  <span className="break-all">{createdResult.loginPath}</span>
                </div>
                <div>
                  <span className="font-semibold text-text-muted">Email: </span>
                  <span>{createdResult.email}</span>
                </div>
                {createdResult.password && (
                  <div>
                    <span className="font-semibold text-text-muted">Password: </span>
                    <span>{createdResult.password}</span>
                  </div>
                )}
                {createdResult.activationLink && (
                  <div className="pt-1">
                    <span className="font-semibold text-text-muted">Activation Link: </span>
                    <div className="mt-1 p-2 rounded border border-border bg-bg-2 break-all text-[10px]">
                      {createdResult.activationLink}
                    </div>
                  </div>
                )}
              </div>
              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const text = createdResult.password
                      ? `MIT Mysore NIRF Faculty Login\nPortal URL: ${createdResult.loginPath}\nEmail: ${createdResult.email}\nPassword: ${createdResult.password}\nDepartment: ${dept?.code || ""}`
                      : `MIT Mysore NIRF Faculty Activation\nPortal URL: ${createdResult.loginPath}\nEmail: ${createdResult.email}\nActivation Link: ${createdResult.activationLink || ""}`;
                    void handleCopyText(text);
                  }}
                  className="nirf-btn nirf-btn-secondary text-xs"
                >
                  <PortalIcon name="check" />
                  <span>{copiedFlag ? "Copied!" : "Copy Login Credentials"}</span>
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setCreatedResult(null);
                  setInviteOpen(false);
                }}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInviteFaculty} className="space-y-4 text-xs">
            {inviteError && (
              <div className="p-3 rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg text-semantic-error font-medium">
                {inviteError}
              </div>
            )}
            <div className="space-y-1.5">
              <label className="font-bold text-text-secondary">Faculty Full Name</label>
              <input
                type="text"
                required
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                placeholder="e.g. Prof. Ananya Rao"
                className="nirf-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="font-bold text-text-secondary">Institutional Email</label>
              <input
                type="email"
                required
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                placeholder="faculty.name@mitmysore.in"
                className="nirf-input"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-text-secondary">
                  Initial Password (Recommended — immediate login)
                </label>
                <button
                  type="button"
                  onClick={() => setInvPassword(generateStrongFacultyPassword())}
                  className="text-[11px] font-bold text-accent-text hover:underline"
                >
                  Generate Strong
                </button>
              </div>
              <input
                type="text"
                minLength={8}
                value={invPassword}
                onChange={(e) => setInvPassword(e.target.value)}
                placeholder="Min 8 characters (or leave empty for email activation link)"
                className="nirf-input font-mono"
              />
              <p className="text-[11px] text-text-muted">
                Leave blank to generate a one-time Supabase activation link instead of setting an immediate password.
              </p>
            </div>
            {actorRole === "coordinator" &&
              (assignableCategories.length === 0 ? (
                <div className="p-3 rounded-[var(--r-md)] border text-[11px] font-medium border-semantic-warning-border bg-semantic-warning-bg text-semantic-warning">
                  Notice: Your Coordinator account currently has 0 Excel sheets assigned by your HOD/Super Admin. Assign sheets to your Coordinator account from HOD Dashboard first, or unlock sheets later.
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-bold text-text-secondary">
                      Sheets to unlock for this Faculty ({invCatIds.length} of {freeForNew.length} selected)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setInvCatIds(
                          invCatIds.length === freeForNew.length ? [] : freeForNew.map((c) => c.id)
                        )
                      }
                      className="text-[11px] font-bold text-accent-text hover:underline"
                    >
                      {freeForNew.length > 0 && invCatIds.length === freeForNew.length ? "Clear All" : "Select All"}
                    </button>
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-2 pr-1 rounded-[var(--r-md)] border border-border bg-panel-2 p-2">
                    {modules
                      .map((m) => ({
                        module: m,
                        cats: assignableCategories.filter((c) => c.module === m.code),
                      }))
                      .filter((g) => g.cats.length > 0)
                      .map(({ module: m, cats }) => (
                        <div key={m.code} className="space-y-1">
                          <p className="text-[11px] font-bold text-text-primary">
                            {m.code} — {m.name}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                            {cats.map((c) => {
                              const checked = invCatIds.includes(c.id);
                              const holder = otherHolder(c.id);
                              return (
                                <label
                                  key={c.id}
                                  className={`flex items-center gap-2 p-1.5 rounded-[var(--r-sm)] border ${
                                    holder ? "cursor-not-allowed" : "cursor-pointer"
                                  } ${
                                    checked
                                      ? "bg-row-selected border-accent text-text-primary font-semibold"
                                      : "bg-bg-2 border-border text-text-secondary hover:border-border-strong"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={Boolean(holder)}
                                    onChange={(e) => {
                                      const isChecked = e.target.checked;
                                      setInvCatIds((prev) =>
                                        isChecked
                                          ? Array.from(new Set([...prev, c.id]))
                                          : prev.filter((id) => id !== c.id)
                                      );
                                    }}
                                    className="h-3.5 w-3.5 accent-[var(--accent)] shrink-0"
                                  />
                                  <span className="min-w-0">
                                    <span className="block truncate">{c.name}</span>
                                    {holder && (
                                      <span className="block text-[11px] text-text-muted">Assigned to {holder}</span>
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                  <p className="text-[11px] text-text-muted">
                    Only the ticked sheets are unlocked. You can change them anytime with Unlock Sheets.
                  </p>
                </div>
              ))}
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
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
                  ? "Creating..."
                  : invPassword.trim()
                  ? "Create Faculty Account"
                  : "Send Faculty Invite"}
              </button>
            </div>
          </form>
        )}
      </NirfModal>

      {/* UNLOCK / ASSIGN EXCEL SHEETS MODAL */}
      <NirfModal
        open={Boolean(assignMemberId)}
        onClose={() => setAssignMemberId(null)}
        title={`Unlock Excel Sheets — ${
          deptFaculty.find((f) => f.user_id === assignMemberId)?.full_name || "Faculty"
        }`}
        subtitle={
          actorRole === "coordinator"
            ? "Select worksheets from your assigned sheets to unlock upload & data entry for this Faculty member"
            : "Select department Excel worksheets to unlock for this Faculty member"
        }
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveAssignments} className="space-y-4 text-xs">
          {(() => {
            // A sheet that is with somebody else can only be removed here, never added.
            const canPick = (id: string) => assignCatIds.includes(id) || !otherHolder(id, assignMemberId);
            const allAssignableIds = assignableCategories.map((c) => c.id).filter(canPick);
            const allSelected =
              allAssignableIds.length > 0 &&
              allAssignableIds.every((id) => assignCatIds.includes(id));

            const previewStatus = getCoordinatorUpdateStatus(
              assignCatIds,
              categoryMap,
              countsByCategory
            );

            const q = assignSearch.trim().toLowerCase();
            const groupedModules = modules
              .map((m) => ({
                module: m,
                allModCats: assignableCategories.filter((c) => c.module === m.code),
                cats: assignableCategories.filter(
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
                      Faculty Scope:
                    </span>
                    <UpdateStatusBadge
                      status={previewStatus}
                      showCounts
                      noun="sheets"
                      unassignedLabel="Locked"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--r-sm)] border border-border bg-panel-2 cursor-pointer font-bold text-text-primary hover:border-border-strong">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={() =>
                        setAssignCatIds(allSelected ? [] : allAssignableIds)
                      }
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    <span>All Available Sheets ({allAssignableIds.length})</span>
                  </label>

                  <input
                    type="search"
                    value={assignSearch}
                    onChange={(e) => setAssignSearch(e.target.value)}
                    placeholder="Filter module or worksheet name..."
                    className="nirf-input py-1.5 text-xs sm:w-64"
                  />
                </div>

                <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                  {groupedModules.length === 0 ? (
                    <div className="p-6 text-center rounded-[var(--r-md)] border border-border bg-panel-2 text-text-muted">
                      {assignableCategories.length === 0
                        ? "No writable worksheets are currently available in your scope to unlock."
                        : "No worksheets match your search filter."}
                    </div>
                  ) : (
                    groupedModules.map(({ module: m, allModCats, cats }) => {
                      const modIds = allModCats.map((c) => c.id).filter(canPick);
                      const modSelected =
                        modIds.length > 0 &&
                        modIds.every((id) => assignCatIds.includes(id));

                      return (
                        <div
                          key={m.code}
                          className="rounded-[var(--r-md)] border border-border bg-panel-2 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                            <span className="font-bold text-text-primary">
                              {m.code} — {m.name}
                            </span>
                            <button
                              type="button"
                              disabled={modIds.length === 0}
                              onClick={() => {
                                if (modSelected) {
                                  const removeSet = new Set(modIds);
                                  setAssignCatIds((prev) =>
                                    prev.filter((id) => !removeSet.has(id))
                                  );
                                } else {
                                  setAssignCatIds((prev) =>
                                    Array.from(new Set([...prev, ...modIds]))
                                  );
                                }
                              }}
                              className="text-[11px] font-bold text-accent-text hover:underline"
                            >
                              {modIds.length === 0
                                ? "All assigned"
                                : modSelected
                                ? "Clear Module"
                                : modIds.length < allModCats.length
                                ? "Unlock Free Sheets"
                                : "Unlock Whole Module"}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {cats.map((c) => {
                              const checked = assignCatIds.includes(c.id);
                              const holder = otherHolder(c.id, assignMemberId);
                              const blocked = !canPick(c.id);
                              const catStatus = getCategoryUpdateStatus(
                                c,
                                countsByCategory
                              );
                              return (
                                <label
                                  key={c.id}
                                  className={`flex items-center justify-between gap-2 p-2 rounded-[var(--r-sm)] border transition-colors ${
                                    blocked ? "cursor-not-allowed" : "cursor-pointer"
                                  } ${
                                    checked
                                      ? "bg-row-selected border-accent text-text-primary font-semibold"
                                      : "bg-bg-2 border-border text-text-secondary hover:border-border-strong"
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={blocked}
                                      onChange={(e) => {
                                        const isChecked = e.target.checked;
                                        setAssignCatIds((prev) =>
                                          isChecked
                                            ? Array.from(new Set([...prev, c.id]))
                                            : prev.filter((id) => id !== c.id)
                                        );
                                      }}
                                      className="h-3.5 w-3.5 accent-[var(--accent)] shrink-0"
                                    />
                                    <span className="min-w-0">
                                      <span className="block truncate">{c.name}</span>
                                      {holder && (
                                        <span
                                          className={`block text-[11px] ${
                                            checked ? "font-semibold text-semantic-warning" : "text-text-muted"
                                          }`}
                                        >
                                          {checked ? "Also assigned to" : "Assigned to"} {holder}
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap shrink-0 tabular-nums ${updatePillClass(
                                      catStatus.state
                                    )}`}
                                  >
                                    {updateStatusText(catStatus)}
                                  </span>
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
                    {busy ? "Saving..." : `Save Unlocked Sheets (${assignCatIds.length})`}
                  </button>
                </div>
              </>
            );
          })()}
        </form>
      </NirfModal>

      {/* RESET FACULTY PASSWORD / LINK MODAL */}
      <NirfModal
        open={Boolean(resetTarget)}
        onClose={() => {
          setResetTarget(null);
          setResetResult(null);
        }}
        title={`Reset Faculty Access — ${resetTarget?.fullName || ""}`}
        subtitle="Set a new direct password or generate a one-time recovery link"
      >
        {resetResult ? (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-[var(--r-md)] border border-semantic-success-border bg-semantic-success-bg text-semantic-success font-medium">
              {resetResult.message}
            </div>
            <div className="p-3.5 rounded-[var(--r-md)] border border-border bg-panel-2 space-y-2 font-mono text-[11px]">
              <div>
                <span className="text-text-muted font-semibold">Login URL: </span>
                <span>{resetResult.loginUrl}</span>
              </div>
              {resetResult.password && (
                <div>
                  <span className="text-text-muted font-semibold">New Password: </span>
                  <span>{resetResult.password}</span>
                </div>
              )}
              {resetResult.actionLink && (
                <div className="break-all text-[10px]">
                  <span className="text-text-muted font-semibold">Reset Link: </span>
                  <span>{resetResult.actionLink}</span>
                </div>
              )}
            </div>
            <div className="flex justify-between items-center pt-2 border-t border-border">
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    resetResult.password
                      ? `Faculty Portal: ${resetResult.loginUrl}\nPassword: ${resetResult.password}`
                      : `Reset Link: ${resetResult.actionLink || ""}`
                  )
                }
                className="nirf-btn nirf-btn-secondary text-xs"
              >
                <span>{copiedFlag ? "Copied!" : "Copy Details"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setResetResult(null);
                }}
                className="nirf-btn nirf-btn-primary text-xs"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleResetFacultyAccess} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-text-secondary">
                  New Password (Optional)
                </label>
                <button
                  type="button"
                  onClick={() => setResetPassword(generateStrongFacultyPassword())}
                  className="text-[11px] font-bold text-accent-text hover:underline"
                >
                  Generate Strong
                </button>
              </div>
              <input
                type="text"
                minLength={10}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Min 10 characters (leave empty for one-time reset link)"
                className="nirf-input font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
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
                  ? "Update Faculty Password"
                  : "Generate Reset Link"}
              </button>
            </div>
          </form>
        )}
      </NirfModal>
    </div>
  );
}
