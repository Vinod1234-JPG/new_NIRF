"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { formatDateTime } from "@/lib/format-date";

interface DirectoryUser {
  user_id: string;
  full_name: string;
  role: string;
  department_id: string | null;
  department_code: string | null;
  department_name: string | null;
  is_active: boolean;
  email: string | null;
  last_sign_in_at: string | null;
  created_at: string | null;
  email_confirmed: boolean;
  has_login: boolean;
}

const ROLE_LABEL: Record<string, string> = {
  developer: "Developer",
  super_admin: "Super Admin",
  dean: "Dean",
  department_admin: "Department Admin (HOD)",
  coordinator: "NIRF Coordinator",
  no_role: "No portal role",
};

const ROLE_ORDER = ["developer", "super_admin", "dean", "department_admin", "coordinator", "no_role"];

const LOGIN_PATH: Record<string, string> = {
  developer: "/developer/login",
  super_admin: "/super-admin/login",
  dean: "/dean/login",
  department_admin: "/department-admin/login",
  coordinator: "/coordinator/login",
};

/** Roles whose credentials the Developer may reset (see invite route). */
const MANAGEABLE = new Set(["super_admin", "dean", "department_admin", "coordinator"]);

function fmt(ts: string | null) {
  return ts ? formatDateTime(ts) : "Never";
}

export function AllUsersPanel() {
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [pwTarget, setPwTarget] = useState<DirectoryUser | null>(null);
  const [newPw, setNewPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [recoveryLink, setRecoveryLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/portal/users", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load users.");
      setUsers(json.users || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load users.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const u of users) c[u.role] = (c[u.role] || 0) + 1;
    return c;
  }, [users]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users
      .filter((u) => roleFilter === "all" || u.role === roleFilter)
      .filter(
        (u) =>
          !q ||
          [u.full_name, u.email, u.department_code, u.department_name]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
      )
      .sort(
        (a, b) =>
          ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
          String(a.department_code || "").localeCompare(String(b.department_code || "")) ||
          a.full_name.localeCompare(b.full_name)
      );
  }, [users, roleFilter, query]);

  const resetAccess = async (u: DirectoryUser, password?: string) => {
    setBusy(true);
    setNotice(null);
    setRecoveryLink(null);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset-access", userId: u.user_id, password: password || "" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reset failed.");
      if (json.mode === "password_updated") {
        setNotice({
          tone: "success",
          text: `New password set for ${json.email}. Share it with the user privately; it is not stored anywhere readable.`,
        });
        setPwTarget(null);
        setNewPw("");
      } else if (json.activationLink) {
        setRecoveryLink(json.activationLink);
        setNotice({ tone: "success", text: `One-time password-reset link created for ${json.email}.` });
      }
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "Reset failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nirf-card p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary">All Users &amp; Login Accounts</h2>
          <p className="text-xs text-text-muted mt-0.5 max-w-3xl">
            Every account: Super Admin, Dean, Department Admin (HOD), NIRF Coordinator and Developer, with
            the login email and login page. Passwords are stored by Supabase only as a one-way hash, so no
            one (including the Developer) can read an existing password. Use <strong>Set password</strong> to
            give a user a new one.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="nirf-btn nirf-btn-secondary min-h-[36px] px-3 text-xs"
        >
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {["all", ...ROLE_ORDER].map((r) => {
          const n = r === "all" ? users.length : counts[r] || 0;
          if (r !== "all" && n === 0) return null;
          return (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`nirf-btn min-h-[32px] px-3 text-xs ${
                roleFilter === r ? "nirf-btn-primary" : "nirf-btn-secondary"
              }`}
            >
              {r === "all" ? "All" : ROLE_LABEL[r] || r} ({n})
            </button>
          );
        })}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, email or department"
          className="nirf-input min-h-[32px] max-w-xs text-xs"
        />
      </div>

      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`p-3 rounded-[var(--r-md)] border text-xs ${
            notice.tone === "error" ? "border-semantic-error-border bg-semantic-error-bg text-semantic-error" : "border-border text-text-primary bg-bg-2"
          }`}
        >
          {notice.text}
          {recoveryLink && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="break-all font-mono text-[11px]">{recoveryLink}</code>
              <button
                type="button"
                className="nirf-btn nirf-btn-secondary min-h-[30px] px-2 text-xs"
                onClick={() => void navigator.clipboard?.writeText(recoveryLink)}
              >
                Copy link
              </button>
            </div>
          )}
        </div>
      )}

      {error ? (
        <div role="alert" className="p-4 rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg text-semantic-error text-xs">
          {error}
        </div>
      ) : loading && users.length === 0 ? (
        <div className="p-8 text-center text-xs text-text-muted">Loading users…</div>
      ) : (
        <div className="table-scroll rounded-[var(--r-md)] border border-border">
          <table className="nirf-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Login email (username)</th>
                <th>Role</th>
                <th>Department</th>
                <th>Login page</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Credentials</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((u) => (
                <tr key={u.user_id}>
                  <td className="font-bold text-text-primary">{u.full_name || "—"}</td>
                  <td className="font-mono">{u.email || "—"}</td>
                  <td>{ROLE_LABEL[u.role] || u.role}</td>
                  <td>{u.department_code ? `${u.department_code} — ${u.department_name}` : "All departments"}</td>
                  <td className="font-mono text-text-muted">{LOGIN_PATH[u.role] || "—"}</td>
                  <td>
                    {u.role === "no_role"
                      ? "No dashboard access"
                      : !u.is_active
                      ? "Disabled"
                      : !u.email_confirmed
                      ? "Not activated"
                      : "Active"}
                  </td>
                  <td className="font-mono text-text-muted">{fmt(u.last_sign_in_at)}</td>
                  <td>
                    {MANAGEABLE.has(u.role) ? (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          className="nirf-btn nirf-btn-secondary min-h-[30px] px-2 text-xs"
                          onClick={() => {
                            setPwTarget(u);
                            setNewPw("");
                            setNotice(null);
                            setRecoveryLink(null);
                          }}
                        >
                          Set password
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          className="nirf-btn nirf-btn-secondary min-h-[30px] px-2 text-xs"
                          onClick={() => void resetAccess(u)}
                        >
                          Reset link
                        </button>
                      </div>
                    ) : (
                      <span className="text-text-muted text-xs">
                        {u.role === "developer" ? "Change in Supabase" : "—"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center text-xs text-text-muted p-6">
                    No users match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {pwTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Set new password"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => !busy && setPwTarget(null)}
        >
          <form
            className="nirf-card w-full max-w-md p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (newPw.trim().length >= 8) void resetAccess(pwTarget, newPw.trim());
            }}
          >
            <h3 className="font-display text-lg font-semibold text-text-primary">Set new password</h3>
            <p className="text-xs text-text-muted">
              {pwTarget.full_name} · <span className="font-mono">{pwTarget.email}</span> ·{" "}
              {ROLE_LABEL[pwTarget.role]}. The old password stops working immediately.
            </p>
            <input
              type="text"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="At least 8 characters"
              className="nirf-input w-full"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="nirf-btn nirf-btn-secondary text-xs"
                disabled={busy}
                onClick={() => setPwTarget(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="nirf-btn nirf-btn-primary text-xs"
                disabled={busy || newPw.trim().length < 8}
              >
                {busy ? "Saving…" : "Save password"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
