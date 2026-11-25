"use client";

import React from "react";
import Link from "next/link";
import {
  Users,
  Database,
  Layers,
  Lock,
  ArrowUpRight,
  Upload,
  Plus,
} from "lucide-react";
import {
  usePlatform,
  categories,
  categoryById,
} from "@/context/platform-context";

export function CoordinatorWorkspace() {
  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    overview,
    assignments,
    auditLogs,
    totalCommittedRecords,
  } = usePlatform();

  const isAuthorizedCoord =
    sessionStatus === "authenticated" &&
    (member?.role === "coordinator" || member?.role === "department_admin");

  const dept = departments.find((d) => d.id === member?.department_id);
  const myAssignedIds = assignments
    .filter((a) => a.user_id === member?.user_id)
    .map((a) => a.category_id);

  const visibleCategories =
    member?.role === "department_admin"
      ? categories.filter(
          (c) => c.scope === "verified-department-and-category-assignment"
        )
      : categories.filter((c) => myAssignedIds.includes(c.id));

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 relative overflow-hidden shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200">
                <Users className="h-3.5 w-3.5" />
                Department NIRF Coordinator Workspace
              </span>
              {dept && (
                <span className="text-xs font-semibold text-emerald-200">
                  • Department: {dept.code}
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Structured Forms, Imports &amp; Assigned Categories
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
              Collaborate on your department&apos;s centralized dataset using validated web forms or original-format XLSX imports. Authorized changes commit directly with automatic audit history.
            </p>
          </div>
        </div>
      </div>

      {!isAuthorizedCoord && (
        <div
          role="status"
          className="donezo-card p-5 bg-semantic-warning-bg/70 border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-amber-950"
        >
          <div className="flex items-start gap-3">
            <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold text-sm">
                {backendConfigured
                  ? "Coordinator Authentication Required"
                  : "Supabase Backend Environment Not Configured"}
              </p>
              <p className="mt-0.5">
                Sign in at{" "}
                <Link href="/coordinator/login" className="font-bold underline">
                  /coordinator/login
                </Link>{" "}
                to view your assigned categories, import Excel workbooks, or enter/edit records.
              </p>
            </div>
          </div>
          <Link
            href="/coordinator/login"
            className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl bg-forest-800 text-white font-bold text-xs flex items-center gap-1.5"
          >
            <span>Coordinator Sign In</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-forest-800 text-white rounded-3xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-200">
              Assigned Categories
            </span>
            <Layers className="h-4 w-4 text-emerald-300" />
          </div>
          <div className="my-2 text-3xl font-extrabold tabular-nums">
            {isAuthorizedCoord ? visibleCategories.length : "—"}
          </div>
          <p className="text-xs text-emerald-100/80">
            Assigned by Department HOD
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Records in Scope
            </span>
            <Database className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-2 text-3xl font-extrabold text-text-primary tabular-nums">
            {isAuthorizedCoord ? totalCommittedRecords.toLocaleString() : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Shared department database records
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Recent Operations
            </span>
            <Upload className="h-4 w-4 text-forest-800" />
          </div>
          <div className="my-2 text-3xl font-extrabold text-text-primary tabular-nums">
            {isAuthorizedCoord ? auditLogs.length : "—"}
          </div>
          <p className="text-xs text-text-muted">
            Logged additions, edits &amp; imports
          </p>
        </div>
      </div>

      {/* Assigned Categories Grid */}
      <div className="donezo-card p-6 space-y-4">
        <div>
          <h2 className="text-base font-extrabold text-text-primary">
            Your Assigned Source Categories
          </h2>
          <p className="text-xs text-text-muted">
            Open any category to inspect existing records, import XLSX data, or add/edit via structured forms
          </p>
        </div>

        {!isAuthorizedCoord ? (
          <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
            Sign in as a Department NIRF Coordinator to see your department&apos;s assigned categories.
          </div>
        ) : visibleCategories.length === 0 ? (
          <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
            No categories have been assigned to your coordinator account yet. Contact your Department HOD to assign categories.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleCategories.map((cat) => {
              const count = overview
                .filter((o) => o.category_id === cat.id)
                .reduce((s, o) => s + Number(o.records || 0), 0);
              return (
                <div
                  key={cat.id}
                  className="donezo-card donezo-card-hover p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-forest-50 text-forest-800">
                        {cat.module}
                      </span>
                      <span className="text-xs font-bold text-text-muted tabular-nums">
                        {count} records
                      </span>
                    </div>
                    <h3 className="text-sm font-extrabold text-text-primary">
                      {cat.name}
                    </h3>
                    <p className="text-xs text-text-muted mt-1 line-clamp-2">
                      {cat.description}
                    </p>
                  </div>
                  <div className="pt-4 mt-4 border-t border-border">
                    <Link
                      href={`/workbooks/${cat.module}?category=${encodeURIComponent(cat.id)}`}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Open Forms &amp; Records</span>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Personal Activity Table */}
      <div className="donezo-card p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-text-primary">
            Your Activity &amp; Audit History
          </h2>
          <Link href="/audit-logs" className="text-xs font-bold text-forest-800 hover:underline">
            Full Audit Log →
          </Link>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-text-muted py-4">
            {isAuthorizedCoord
              ? "No personal activity recorded yet."
              : "Sign in to view your activity log."}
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
                      {categoryById(a.category_id || "")?.name || "Workspace"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
