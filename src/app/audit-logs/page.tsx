"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Search, History, Lock, ArrowUpRight } from "lucide-react";
import { usePlatform, categoryById } from "@/context/platform-context";
import { roleNames, Role } from "@/features/portal/model";

export default function AuditLogsPage() {
  const { sessionStatus, backendConfigured, member, auditLogs, departments } =
    usePlatform();
  const [searchQuery, setSearchQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");

  const filteredLogs = auditLogs.filter((log) => {
    const matchesAction = actionFilter === "ALL" || log.action === actionFilter;
    const catName = categoryById(log.category_id || "")?.name || "Platform";
    const matchesSearch =
      searchQuery === "" ||
      log.action.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.actor_role.toLowerCase().includes(searchQuery.toLowerCase()) ||
      catName.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesAction && matchesSearch;
  });

  const uniqueActions = Array.from(new Set(auditLogs.map((l) => l.action)));

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 relative overflow-hidden shadow-lg">
        <div className="relative z-10 space-y-2 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200">
            <History className="h-3.5 w-3.5" />
            Server-Generated Append-Only Audit Ledger
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Institutional Activity &amp; Audit Logs
          </h1>
          <p className="text-xs sm:text-sm text-emerald-100/85">
            Automatic record of authenticated operations scoped by RLS policy: record creations, edits, archival/restoration, configuration publishes, invitations, and exports.
          </p>
        </div>
      </div>

      {sessionStatus !== "authenticated" || !member ? (
        <div className="donezo-card p-8 text-center space-y-3">
          <Lock className="h-8 w-8 text-forest-800 mx-auto" />
          <h2 className="text-base font-extrabold text-text-primary">
            Sign In Required to View Audit History
          </h2>
          <p className="text-xs text-text-muted max-w-md mx-auto">
            {backendConfigured
              ? "Authenticate via your role portal to view server-scoped audit logs."
              : "Supabase backend credentials are not configured yet. No fabricated log entries are shown."}
          </p>
          <Link
            href="/auth/login"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-forest-800 text-white text-xs font-bold"
          >
            <span>Portal Sign In</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="donezo-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search actions, roles, categories..."
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-border text-xs bg-surface text-text-primary"
              />
            </div>

            <select
              aria-label="Filter by audit action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-border text-xs bg-surface font-semibold"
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
            <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
              No audit events recorded for this scope yet.
            </div>
          ) : (
            <div className="table-scroll rounded-2xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                  <tr>
                    <th className="py-3 px-4">Timestamp (UTC)</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Actor Role</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Revision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-forest-50/40">
                      <td className="py-3 px-4 font-mono text-text-muted whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-forest-800">
                        {log.action}
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        {roleNames[log.actor_role as Role] || log.actor_role}
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {departments.find((d) => d.id === log.department_id)
                          ?.code || "Institutional"}
                      </td>
                      <td className="py-3 px-4">
                        {categoryById(log.category_id || "")?.name || "Platform"}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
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
