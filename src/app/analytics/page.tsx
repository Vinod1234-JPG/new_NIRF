"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  Table as TableIcon,
  Info,
  BarChart3,
  Layers,
  Lock,
  ArrowUpRight,
} from "lucide-react";
import {
  usePlatform,
  modules,
  categoryById,
} from "@/context/platform-context";

export default function AnalyticsPage() {
  const {
    sessionStatus,
    member,
    departments,
    overview,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
    getScoreStatus,
  } = usePlatform();

  const [showTable, setShowTable] = useState(false);
  const scoreStatus = getScoreStatus();

  const isAuthorized =
    sessionStatus === "authenticated" &&
    member &&
    member.role !== "developer";

  const moduleBreakdown = modules.map((m) => ({
    module: m.code,
    name: m.name,
    weight: `${m.weight}%`,
    records: overview
      .filter((o) => categoryById(o.category_id)?.module === m.code)
      .reduce((s, r) => s + Number(r.records || 0), 0),
  }));

  return (
    <div className="space-y-6 pb-12">
      {/* Donezo Analytics Header */}
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200 mb-2">
            <BarChart3 className="h-3.5 w-3.5" />
            Analytics &amp; Reporting Center
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Institutional Coverage &amp; Parameter Analytics
          </h1>
          <p className="text-xs sm:text-sm text-emerald-100/85 mt-1">
            Real authorized database counts and calculation statuses across TLR, RP, GO, OI, and PR.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowTable(!showTable)}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-white text-forest-900 hover:bg-forest-50 text-xs font-bold flex items-center gap-2 self-start shrink-0"
        >
          <TableIcon className="h-4 w-4" />
          <span>{showTable ? "Chart View" : "Accessible Table"}</span>
        </button>
      </div>

      {/* KPI Cards (Zero fake numbers!) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-forest-800 text-white rounded-3xl p-5 flex flex-col justify-between">
          <p className="text-xs font-bold text-emerald-200">
            Authorized Records in Scope
          </p>
          <p className="text-3xl font-extrabold my-2 tabular-nums">
            {isAuthorized ? totalCommittedRecords.toLocaleString() : "—"}
          </p>
          <p className="text-xs text-emerald-100/80">
            {isAuthorized ? "Matching active filters" : "Sign in required"}
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <p className="text-xs font-bold text-text-muted">
            Populated Input Categories
          </p>
          <p className="text-3xl font-extrabold text-text-primary my-2 tabular-nums">
            {isAuthorized
              ? `${coveredCategoriesCount} / ${totalInputCategoriesCount}`
              : "—"}
          </p>
          <p className="text-xs text-text-muted">
            Input worksheets with data
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <p className="text-xs font-bold text-text-muted">
            Composite Official Score
          </p>
          <p className="text-2xl font-extrabold text-semantic-warning my-2">
            {scoreStatus.isCalculable ? scoreStatus.overallScore : "Unavailable"}
          </p>
          <p className="text-xs text-text-muted">
            Requires verified formula evaluation
          </p>
        </div>

        <div className="donezo-card p-5 flex flex-col justify-between">
          <p className="text-xs font-bold text-text-muted">
            Perception Survey Marks
          </p>
          <p className="text-2xl font-extrabold text-semantic-warning my-2">
            Unavailable
          </p>
          <p className="text-xs text-text-muted">
            External NIRF benchmark; never inferred
          </p>
        </div>
      </div>

      {/* Module Breakdown Chart or Table */}
      <div className="donezo-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-text-primary">
              Record Distribution by NIRF Module
            </h2>
            <p className="text-xs text-text-muted">
              Reflects live committed records in your authorized scope
            </p>
          </div>
          <Layers className="h-4 w-4 text-forest-800" />
        </div>

        {!isAuthorized ? (
          <div className="p-10 rounded-2xl border border-border bg-canvas/50 text-center space-y-3">
            <Lock className="h-7 w-7 text-forest-800 mx-auto" />
            <p className="text-xs text-text-muted max-w-md mx-auto">
              Sign in with an institutional role (Super Admin, Dean, HOD, or Coordinator) to view real module analytics. Developer accounts have no default institutional data access.
            </p>
            <Link
              href="/auth/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-forest-800 text-white text-xs font-bold"
            >
              <span>Portal Sign In</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : totalCommittedRecords === 0 ? (
          <div className="p-10 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
            No imported or manual records available for current filters. Import XLSX workbooks or add records to generate live charts.
          </div>
        ) : showTable ? (
          <div className="table-scroll rounded-2xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                <tr>
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">Weightage</th>
                  <th className="py-3 px-4">Committed Records</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {moduleBreakdown.map((m) => (
                  <tr key={m.module}>
                    <td className="py-3 px-4 font-mono font-bold text-forest-800">
                      {m.module}
                    </td>
                    <td className="py-3 px-4 font-semibold">{m.name}</td>
                    <td className="py-3 px-4 tabular-nums">{m.weight}</td>
                    <td className="py-3 px-4 font-bold tabular-nums">{m.records}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={moduleBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE9" vertical={false} />
                <XAxis dataKey="module" tick={{ fill: "#4B5565", fontSize: 12 }} />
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

      {/* Category Details Table */}
      {isAuthorized && overview.length > 0 && (
        <div className="donezo-card p-6 space-y-4">
          <h2 className="text-base font-extrabold text-text-primary">
            Populated Source Categories Drill-Down
          </h2>
          <div className="table-scroll rounded-2xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas border-b border-border text-text-muted font-bold uppercase">
                <tr>
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Records</th>
                  <th className="py-3 px-4">Last Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {overview.map((row, idx) => {
                  const cat = categoryById(row.category_id);
                  return (
                    <tr key={idx}>
                      <td className="py-3 px-4 font-mono font-bold text-forest-800">
                        {cat?.module}
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <Link
                          href={`/workbooks/${cat?.module}?category=${encodeURIComponent(
                            row.category_id
                          )}`}
                          className="text-forest-800 hover:underline"
                        >
                          {cat?.name || row.category_id}
                        </Link>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {departments.find((d) => d.id === row.department_id)
                          ?.code || "Institutional"}
                      </td>
                      <td className="py-3 px-4 font-bold tabular-nums">
                        {row.records}
                      </td>
                      <td className="py-3 px-4 text-text-muted tabular-nums">
                        {new Date(row.last_updated).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Calculation Provenance Banner */}
      <div className="donezo-card p-4 bg-forest-50/70 border-forest-200 text-xs text-text-secondary flex items-start gap-3">
        <Info className="h-4 w-4 text-forest-800 shrink-0 mt-0.5" />
        <p>
          <strong>Calculation Policy:</strong> Missing inputs are never replaced with zero, medians are never averaged across departments, and national normalization parameters remain unavailable until officially evaluated.
        </p>
      </div>
    </div>
  );
}
