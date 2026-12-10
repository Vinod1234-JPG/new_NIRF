"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Search, History, Lock } from "lucide-react";
import { usePlatform } from "@/context/platform-context";
import { roleNames, Role } from "@/features/portal/model";
import { PortalIcon } from "@/components/landing/portal-theme";
import { NirfSkeleton } from "@/components/ui/nirf-ui";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import { formatDateTime } from "@/lib/format-date";

export default function AuditLogsPage() {
  const { sessionStatus, backendConfigured, member, auditLogs, departments, categoryById } =
    usePlatform();
  const [searchQuery, setSearchQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");

  const isLoadingSession = sessionStatus === "loading";

  const filteredLogs = useMemo(
    () =>
      auditLogs.filter((log) => {
        const matchesAction = actionFilter === "ALL" || log.action === actionFilter;
        const catName = categoryById(log.category_id || "")?.name || "Platform";
        const q = searchQuery.toLowerCase();
        const matchesSearch =
          q === "" ||
          log.action.toLowerCase().includes(q) ||
          log.actor_role.toLowerCase().includes(q) ||
          catName.toLowerCase().includes(q);
        return matchesAction && matchesSearch;
      }),
    [auditLogs, actionFilter, searchQuery, categoryById]
  );

  const uniqueActions = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.action))),
    [auditLogs]
  );

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Server-Generated Append-Only Audit Ledger</span>
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            Institutional Activity &amp; Audit Logs
          </h1>
          <p className="text-sm text-text-muted max-w-2xl">
            Automatic record of authenticated operations scoped by RLS policy across creations, edits, archival/restoration, publishes, and exports.
          </p>
        </div>
        <div className="shrink-0 self-start">
          <DashboardManualButton manualKey="audit_logs" />
        </div>
      </div>

      {isLoadingSession ? (
        <div className="nirf-card p-6 space-y-3">
          <NirfSkeleton className="h-10 w-72" />
          <NirfSkeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : sessionStatus !== "authenticated" || !member ? (
        <div className="nirf-card p-8 text-center space-y-3">
          <Lock className="h-8 w-8 text-accent-text mx-auto" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-text-primary">
            Sign In Required to View Audit History
          </h2>
          <p className="text-xs text-text-muted max-w-md mx-auto">
            {backendConfigured
              ? "Authenticate via your role portal to view server-scoped audit logs."
              : "Supabase backend credentials are not configured yet. No fabricated log entries are shown."}
          </p>
          <Link
            href="/auth/login"
            className="nirf-btn nirf-btn-primary text-xs inline-flex"
          >
            <span>Portal Sign In</span>
            <PortalIcon name="arrow" />
          </Link>
        </div>
      ) : (
        <div className="nirf-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search
                className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search actions, roles, categories..."
                aria-label="Search audit logs"
                className="nirf-input pl-9 text-xs"
              />
            </div>

            <select
              aria-label="Filter by audit action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="nirf-input sm:w-56 text-xs font-semibold"
            >
              <option value="ALL">All Actions ({auditLogs.length})</option>
              {uniqueActions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-8 rounded-xl border border-border bg-bg-2 text-center text-xs text-text-muted">
              No audit events recorded for this scope yet.
            </div>
          ) : (
            <div className="table-scroll rounded-xl border border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Timestamp (UTC)</th>
                    <th>Action</th>
                    <th>Actor Role</th>
                    <th>Department</th>
                    <th>Category</th>
                    <th>Revision</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="font-mono text-text-muted whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="font-mono font-bold text-accent-text">
                        {log.action}
                      </td>
                      <td className="font-semibold">
                        {roleNames[log.actor_role as Role] || log.actor_role}
                      </td>
                      <td className="font-mono">
                        {departments.find((d) => d.id === log.department_id)
                          ?.code || "Institutional"}
                      </td>
                      <td>
                        {categoryById(log.category_id || "")?.name || "Platform"}
                      </td>
                      <td className="font-mono tabular-nums">
                        {log.revision ?? "—"}
                      </td>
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
