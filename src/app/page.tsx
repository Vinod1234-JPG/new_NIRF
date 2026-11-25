"use client";

import React from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Building2,
  Users,
  ArrowRight,
  Database,
  BarChart3,
  CheckCircle2,
  GraduationCap,
  Layers,
  Lock,
} from "lucide-react";
import { usePlatform, modules } from "@/context/platform-context";

export default function HomePage() {
  const {
    sessionStatus,
    member,
    branding,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
  } = usePlatform();

  const roles = [
    {
      title: "Super Admin",
      badge: "Institution Admin",
      badgeColor: "bg-forest-50 text-forest-800 border-forest-200",
      icon: ShieldCheck,
      desc: "Institutional analytics, department creation, HOD/coordinator invitations, and exact-template exports.",
      href: "/super-admin/login",
      workspaceHref: "/super-admin",
    },
    {
      title: "Dean Quality",
      badge: "Read-Only Monitor",
      badgeColor: "bg-blue-50 text-blue-800 border-blue-200",
      icon: GraduationCap,
      desc: "Identical institutional read access, charts, drill-downs, activity visibility, and report downloads.",
      href: "/dean/login",
      workspaceHref: "/dean",
    },
    {
      title: "Department Admin / HOD",
      badge: "Department Scope",
      badgeColor: "bg-emerald-50 text-emerald-800 border-emerald-200",
      icon: Building2,
      desc: "Department analytics, multi-coordinator provisioning, category assignments, and record management.",
      href: "/department-admin/login",
      workspaceHref: "/department-admin",
    },
    {
      title: "NIRF Coordinator",
      badge: "Assigned Data Entry",
      badgeColor: "bg-amber-50 text-amber-800 border-amber-200",
      icon: Users,
      desc: "Guided web forms, record editing, staged Excel import wizard, evidence links, and personal logs.",
      href: "/coordinator/login",
      workspaceHref: "/coordinator",
    },
    {
      title: "Developer Console",
      badge: "Configuration Role",
      badgeColor: "bg-purple-50 text-purple-800 border-purple-200",
      icon: Database,
      desc: "36-category schema definitions, 2,282 formula registry, theme presets, and technical audit history.",
      href: "/developer/login",
      workspaceHref: "/developer",
    },
  ];

  return (
    <div className="space-y-8 pb-12">
      {/* Hero Banner */}
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-10 relative overflow-hidden shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="space-y-4 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200">
                {branding.institutionName}
              </span>
              <span className="text-xs text-emerald-200 font-semibold">
                • {branding.academicYear}
              </span>
            </div>

            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
              NIRF Engineering Data Visualization &amp; Management Portal
            </h1>

            <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
              Import existing institutional workbooks, visualize verified metrics across all 5 NIRF modules and 36 exact categories, enter or update records via structured forms, and export using the immutable original Excel templates.
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-3">
              <Link
                href="/auth/login"
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-white text-forest-900 hover:bg-forest-50 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors"
              >
                <Lock className="h-4 w-4 text-forest-800" />
                <span>Sign In to Dedicated Role Portal</span>
              </Link>
              <Link
                href="/analytics"
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-forest-800 hover:bg-forest-700 text-white font-bold text-xs sm:text-sm flex items-center gap-2 border border-emerald-400/20 transition-colors"
              >
                <BarChart3 className="h-4 w-4 text-emerald-300" />
                <span>Explore Analytics Center</span>
              </Link>
            </div>
          </div>

          {/* Honest Live Workspace Card */}
          <div className="rounded-2xl bg-forest-800/90 border border-emerald-400/20 p-5 min-w-[230px] shadow-xl space-y-3 shrink-0">
            <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
              Live Data Coverage
            </p>
            <div className="text-3xl font-black text-white tabular-nums">
              {sessionStatus === "authenticated" && member
                ? `${coveredCategoriesCount} / ${totalInputCategoriesCount}`
                : "36 Categories"}
            </div>
            <p className="text-xs text-emerald-100/80 tabular-nums">
              {sessionStatus === "authenticated" && member
                ? `${totalCommittedRecords.toLocaleString()} authorized records loaded`
                : "Sign in to load verified institutional counts"}
            </p>
          </div>
        </div>
      </div>

      {/* 5 Dedicated Role Portals */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-text-primary">
            Five Dedicated Role Portals &amp; Logins
          </h2>
          <Link
            href="/auth/login"
            className="text-xs font-bold text-forest-800 hover:underline"
          >
            Role Login Selector →
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {roles.map((r) => {
            const Icon = r.icon;
            return (
              <div
                key={r.title}
                className="donezo-card donezo-card-hover p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="w-10 h-10 rounded-xl bg-forest-800 text-white flex items-center justify-center shrink-0">
                      <Icon className="h-4 w-4 text-emerald-300" />
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${r.badgeColor}`}
                    >
                      {r.badge}
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-text-primary mb-1">
                    {r.title}
                  </h3>
                  <p className="text-xs text-text-muted leading-relaxed mb-4">
                    {r.desc}
                  </p>
                </div>

                <div className="pt-3 border-t border-border flex flex-col gap-2">
                  <Link
                    href={r.href}
                    className="w-full min-h-[38px] py-2 px-3 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Login Route</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href={r.workspaceHref}
                    className="w-full py-1.5 text-center text-xs font-bold text-forest-800 hover:underline"
                  >
                    Preview Workspace
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5 NIRF Modules */}
      <div className="donezo-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
          <div>
            <h2 className="text-base font-extrabold text-text-primary">
              Five NIRF Engineering Modules (36 Exact Worksheets • 2,282 Audited Formulas)
            </h2>
            <p className="text-xs text-text-muted">
              Structured dashboards, charts, record tables, and validated web forms replacing offline spreadsheet chaos
            </p>
          </div>
          <span className="text-xs font-bold text-forest-800 bg-forest-50 px-3 py-1 rounded-full border border-forest-200 tabular-nums self-start">
            Immutable Template Export Fidelity
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {modules.map((wb) => (
            <div
              key={wb.code}
              className="p-4 rounded-2xl border border-border bg-canvas/40 hover:border-forest-500 transition-colors flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-0.5 rounded-lg bg-forest-800 text-white font-mono font-bold text-xs">
                    {wb.code}
                  </span>
                  <span className="text-xs font-bold text-text-muted tabular-nums">
                    Weightage: {wb.weight}%
                  </span>
                </div>
                <h3 className="text-sm font-extrabold text-text-primary">
                  {wb.name}
                </h3>
                <p className="text-xs text-text-muted leading-snug">
                  {wb.description}
                </p>
              </div>

              <div className="pt-3 mt-3 border-t border-border flex items-center justify-between text-xs">
                <span className="text-text-muted font-mono">
                  {wb.count} Worksheets
                </span>
                <Link
                  href={`/workbooks/${wb.code}`}
                  className="px-3 py-1.5 rounded-lg bg-forest-800 hover:bg-forest-900 text-white font-bold text-xs flex items-center gap-1"
                >
                  <Layers className="h-3.5 w-3.5 text-emerald-300" />
                  <span>Open Categories</span>
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Architecture Guarantees */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="donezo-card p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-text-primary">
            <CheckCircle2 className="h-4 w-4 text-semantic-success shrink-0" />
            <span>No Embedded Spreadsheet Canvas</span>
          </div>
          <p className="text-xs text-text-muted">
            Original Excel templates define data structure and exact export formatting — never an in-browser cell editor.
          </p>
        </div>

        <div className="donezo-card p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-text-primary">
            <CheckCircle2 className="h-4 w-4 text-semantic-success shrink-0" />
            <span>Direct Validated Persistence</span>
          </div>
          <p className="text-xs text-text-muted">
            No human approval queues or bottlenecks; authorized imports and edits validate automatically and log immutably.
          </p>
        </div>

        <div className="donezo-card p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-text-primary">
            <CheckCircle2 className="h-4 w-4 text-semantic-success shrink-0" />
            <span>Honest Calculation Provenance</span>
          </div>
          <p className="text-xs text-text-muted">
            Missing inputs, unavailable external normalizations, and circular source formulas are surfaced honestly — never fabricated.
          </p>
        </div>
      </div>
    </div>
  );
}
