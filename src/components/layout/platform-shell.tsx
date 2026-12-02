"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ShieldCheck,
  Users,
  BarChart3,
  FolderGit2,
  History,
  Menu,
  X,
  Database,
  GraduationCap,
  Layers,
  Search,
  Download,
  Bell,
  LogOut,
  ChevronRight,
  Lock,
  CalendarDays,
  RefreshCw,
} from "lucide-react";
import { usePlatform, categories, modules } from "@/context/platform-context";
import { roleNames } from "@/features/portal/model";

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isStandalonePortalPage = pathname === "/" || pathname === "/auth/login";
  const isAuthPage = pathname.startsWith("/auth") || pathname.endsWith("/login");

  const {
    sessionStatus,
    backendConfigured,
    member,
    departments,
    cycles,
    activeCycleId,
    setActiveCycleId,
    activeDepartmentId,
    setActiveDepartmentId,
    branding,
    refreshWorkspace,
    signOut,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
    isLoadingData,
    dataError,
  } = usePlatform();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        // Focus workspace category search only when not explicitly looking for browser find inside an editor
        if (document.activeElement?.tagName !== "INPUT") {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      }
      if (e.key === "Escape") {
        setSearchFocused(false);
        setStatusPopoverOpen(false);
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (isStandalonePortalPage) {
    return <>{children}</>;
  }

  if (isAuthPage) {
    return <main id="main-content" className="min-h-screen bg-canvas">{children}</main>;
  }

  const role = member?.role;

  const navPortals = [
    { name: "Overview Gateway", href: "/", icon: Layers, visible: true },
    { name: "Super Admin Hub", href: "/super-admin", icon: ShieldCheck, visible: !role || role === "super_admin" },
    { name: "Dean Monitoring", href: "/dean", icon: GraduationCap, visible: !role || role === "dean" },
    { name: "Department Admin", href: "/department-admin", icon: Building2, visible: !role || role === "department_admin" },
    { name: "Coordinator Space", href: "/coordinator", icon: Users, visible: !role || role === "coordinator" || role === "department_admin" },
    { name: "Developer Console", href: "/developer", icon: Database, visible: !role || role === "developer" },
  ].filter((p) => p.visible);

  const navWorkbooks = modules.map((m) => ({
    code: m.code,
    name: m.name,
    weight: `${m.weight}%`,
    sheets: m.count,
    href: `/workbooks/${m.code}`,
  }));

  const navGovernance = [
    {
      name: "Analytics & Reports",
      href: "/analytics",
      icon: BarChart3,
      badge: member ? `${coveredCategoriesCount}/${totalInputCategoriesCount}` : undefined,
      visible: role !== "developer",
    },
    {
      name: "Supporting Evidence",
      href: "/evidence",
      icon: FolderGit2,
      visible: role !== "developer",
    },
    {
      name: "Activity & Audit Logs",
      href: "/audit-logs",
      icon: History,
      visible: true,
    },
  ].filter((g) => g.visible);

  const searchResults =
    searchQuery.trim().length > 0
      ? categories
          .filter((c) =>
            `${c.module} ${c.name} ${c.description}`
              .toLowerCase()
              .includes(searchQuery.trim().toLowerCase())
          )
          .slice(0, 8)
      : [];

  const getBreadcrumb = () => {
    if (pathname === "/") return "Portal Gateway";
    if (pathname.startsWith("/developer")) return "Developer Console";
    if (pathname.startsWith("/super-admin")) return "Super Admin Hub";
    if (pathname.startsWith("/dean")) return "Dean Monitoring";
    if (pathname.startsWith("/department-admin")) return "Department Admin (HOD)";
    if (pathname.startsWith("/coordinator")) return "Coordinator Workspace";
    if (pathname.startsWith("/workbooks/")) {
      const code = pathname.split("/")[2]?.toUpperCase();
      return `${code || "Module"} Categories`;
    }
    if (pathname.startsWith("/analytics")) return "Analytics & Reports";
    if (pathname.startsWith("/evidence")) return "Supporting Evidence";
    if (pathname.startsWith("/audit-logs")) return "Activity & Audit Logs";
    return "Workspace";
  };

  const SidebarContent = (
    <div className="flex w-full min-w-0 flex-col justify-between min-h-full p-4 space-y-6">
      <div className="space-y-6 min-w-0">
        {/* Workspaces Navigation */}
        <div>
          <p className="px-3 text-xs font-extrabold text-text-muted uppercase tracking-wider mb-2">
            Workspaces
          </p>
          <nav aria-label="Role workspaces" className="space-y-1">
            {navPortals.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={() => setMobileDrawerOpen(false)}
                  className={`flex items-center justify-between min-h-[40px] rounded-2xl px-3 py-2 text-xs font-semibold transition-colors duration-150 ${
                    isActive
                      ? "bg-forest-800 text-white shadow-sm"
                      : "text-text-secondary hover:bg-forest-50 hover:text-forest-900"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? "text-emerald-300" : "text-text-muted"
                      }`}
                    />
                    <span className="truncate">{item.name}</span>
                  </div>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* NIRF 5 Modules Navigation */}
        <div>
          <div className="flex items-center justify-between px-3 mb-2">
            <p className="text-xs font-extrabold text-text-muted uppercase tracking-wider">
              NIRF Modules
            </p>
            <span className="text-xs font-bold text-forest-800 bg-forest-50 px-2 py-0.5 rounded-full tabular-nums">
              36
            </span>
          </div>
          <nav aria-label="NIRF modules" className="space-y-1">
            {navWorkbooks.map((item) => {
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.code}
                  href={item.href}
                  onClick={() => setMobileDrawerOpen(false)}
                  className={`flex items-center justify-between gap-2 min-w-0 min-h-[40px] rounded-2xl px-3 py-2 text-xs font-semibold transition-colors duration-150 ${
                    isActive
                      ? "bg-forest-800 text-white shadow-sm"
                      : "text-text-secondary hover:bg-forest-50 hover:text-forest-900"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`px-1.5 py-0.5 rounded text-xs font-mono font-bold shrink-0 ${
                        isActive
                          ? "bg-forest-900 text-emerald-300"
                          : "bg-canvas text-forest-800"
                      }`}
                    >
                      {item.code}
                    </span>
                    <span className="truncate">{item.name}</span>
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums shrink-0 ${
                      isActive ? "text-emerald-300" : "text-text-muted"
                    }`}
                  >
                    {item.weight}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Governance & Reporting Navigation */}
        <div>
          <p className="px-3 text-xs font-extrabold text-text-muted uppercase tracking-wider mb-2">
            Reporting &amp; Audit
          </p>
          <nav aria-label="Reporting and audit" className="space-y-1">
            {navGovernance.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={() => setMobileDrawerOpen(false)}
                  className={`flex items-center justify-between min-h-[40px] rounded-2xl px-3 py-2 text-xs font-semibold transition-colors duration-150 ${
                    isActive
                      ? "bg-forest-800 text-white shadow-sm"
                      : "text-text-secondary hover:bg-forest-50 hover:text-forest-900"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? "text-emerald-300" : "text-text-muted"
                      }`}
                    />
                    <span className="truncate">{item.name}</span>
                  </div>
                  {item.badge && (
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full tabular-nums ${
                        isActive
                          ? "bg-forest-900 text-emerald-300"
                          : "bg-forest-50 text-forest-800"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Bottom Summary Card */}
      <div className="pt-4 border-t border-border">
        <div className="bg-forest-900 rounded-3xl p-4 text-white relative overflow-hidden shadow-md">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold text-emerald-300">
              {branding.academicYear}
            </span>
            <Lock className="h-3.5 w-3.5 text-emerald-300" />
          </div>
          <p className="text-xs font-bold text-white truncate">
            {branding.institutionName}
          </p>
          <p className="text-xs text-emerald-100/75 mt-0.5 mb-3">
            5 Workbooks • 36 Categories • 2,282 Formulas
          </p>
          <Link
            href={member ? "/workbooks/TLR" : "/auth/login"}
            onClick={() => setMobileDrawerOpen(false)}
            className="w-full min-h-[38px] bg-forest-700 hover:bg-forest-600 text-white text-xs font-bold py-2 px-3 rounded-xl transition-colors flex items-center justify-center gap-1.5"
          >
            {member ? (
              <>
                <Download className="h-3.5 w-3.5 text-emerald-300" />
                <span>Open Workbook Modules</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 text-emerald-300" />
                <span>Sign In to Workspace</span>
              </>
            )}
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-text-primary">
      {/* Top Enterprise Header */}
      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-border bg-surface/95 backdrop-blur-md px-4 sm:px-6 gap-3">
        {/* Left: Sidebar Toggle, Mobile Drawer Button, Branding & Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 1024) {
                setMobileDrawerOpen(!mobileDrawerOpen);
              } else {
                setSidebarOpen(!sidebarOpen);
              }
            }}
            aria-label="Toggle sidebar navigation"
            className="min-w-[40px] min-h-[40px] p-2 rounded-xl hover:bg-forest-50 text-text-secondary transition-colors flex items-center justify-center shrink-0"
          >
            {mobileDrawerOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>

          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-forest-800 text-white flex items-center justify-center font-extrabold text-sm shadow-sm shrink-0">
              NIRF
            </div>
            <div className="min-w-0 hidden sm:block">
              <div className="flex items-center gap-2">
                <span className="text-sm font-extrabold text-text-primary truncate max-w-[230px]">
                  {branding.institutionName}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-text-muted">
                <span>Engineering Portal</span>
                <ChevronRight className="h-3 w-3 shrink-0" />
                <span className="font-semibold text-forest-800 truncate">
                  {getBreadcrumb()}
                </span>
              </div>
            </div>
          </Link>
        </div>

        {/* Center: Global Category Search */}
        <div className="hidden md:block relative w-full max-w-sm lg:max-w-md">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search 36 NIRF source categories"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Jump to any of 36 NIRF categories..."
              className="w-full min-h-[38px] pl-9 pr-12 py-1.5 bg-canvas border border-border rounded-2xl text-xs text-text-primary placeholder-text-tertiary focus:bg-surface focus:border-forest-800 focus:outline-none transition-colors"
            />
            <span className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
              <kbd className="text-[11px] font-mono text-text-muted bg-surface px-1.5 py-0.5 rounded border border-border">
                ⌘F
              </kbd>
            </span>
          </div>

          {searchFocused && searchResults.length > 0 && (
            <div className="absolute left-0 right-0 mt-2 rounded-2xl border border-border bg-surface shadow-xl p-2 z-50 max-h-80 overflow-y-auto">
              <div className="flex items-center justify-between px-2 py-1 text-xs font-bold text-text-muted">
                <span>Matching Source Categories</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchFocused(false);
                  }}
                  className="text-forest-800 hover:underline"
                >
                  Close
                </button>
              </div>
              {searchResults.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/workbooks/${cat.module}?category=${encodeURIComponent(cat.id)}`}
                  onClick={() => setSearchFocused(false)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-forest-50 text-xs transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-forest-800">
                        {cat.module}
                      </span>
                      <span className="font-bold text-text-primary truncate">
                        {cat.name}
                      </span>
                    </div>
                    <p className="text-xs text-text-muted truncate">
                      {cat.description}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-text-muted shrink-0" />
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Right: Scoped Filters (when authenticated), Notifications & Auth Status */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {member && (
            <div className="hidden xl:flex items-center gap-2">
              <div className="flex items-center gap-1.5 bg-canvas border border-border rounded-xl px-2.5 py-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-text-muted" />
                <select
                  aria-label="Active Assessment Cycle"
                  value={activeCycleId}
                  onChange={(e) => setActiveCycleId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-text-primary focus:outline-none"
                >
                  <option value="">All Cycles</option>
                  {cycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {(member.role === "super_admin" || member.role === "dean") && (
                <div className="flex items-center gap-1.5 bg-canvas border border-border rounded-xl px-2.5 py-1.5">
                  <Building2 className="h-3.5 w-3.5 text-text-muted" />
                  <select
                    aria-label="Department Filter"
                    value={activeDepartmentId}
                    onChange={(e) => setActiveDepartmentId(e.target.value)}
                    className="bg-transparent text-xs font-semibold text-text-primary focus:outline-none max-w-[140px]"
                  >
                    <option value="">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* System Health / Notifications Trigger */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setStatusPopoverOpen(!statusPopoverOpen)}
              aria-label="System connection and status details"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-canvas hover:bg-forest-50 border border-border text-text-secondary flex items-center justify-center relative transition-colors"
            >
              <Bell className="h-4 w-4" />
              <span
                className={`absolute top-2 right-2 w-2 h-2 rounded-full ${
                  sessionStatus === "authenticated"
                    ? "bg-emerald-500"
                    : "bg-amber-500"
                }`}
              />
            </button>

            {statusPopoverOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-surface p-4 shadow-xl z-50 text-xs space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <span className="font-extrabold text-text-primary">
                    Workspace &amp; Backend Status
                  </span>
                  <button
                    type="button"
                    onClick={() => void refreshWorkspace()}
                    className="text-forest-800 hover:underline flex items-center gap-1 font-semibold"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isLoadingData ? "animate-spin" : ""}`}
                    />
                    Refresh
                  </button>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">Supabase Config</span>
                    <span
                      className={`font-bold ${
                        backendConfigured
                          ? "text-semantic-success"
                          : "text-semantic-warning"
                      }`}
                    >
                      {backendConfigured ? "Configured" : "Pending Credentials"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">Session Auth</span>
                    <span className="font-bold text-text-primary capitalize">
                      {sessionStatus.replace("_", " ")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">Records Loaded</span>
                    <span className="font-bold tabular-nums text-text-primary">
                      {member ? totalCommittedRecords : "Unauthenticated"}
                    </span>
                  </div>
                  {dataError && (
                    <p className="text-semantic-error pt-1">{dataError}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* User Account / Login CTA (Zero Fake Role Switching!) */}
          {member ? (
            <div className="flex items-center gap-2.5 pl-2 border-l border-border">
              <div className="hidden lg:block text-right">
                <p className="text-xs font-extrabold text-text-primary leading-tight">
                  {member.full_name}
                </p>
                <p className="text-xs text-text-muted leading-tight">
                  {roleNames[member.role]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label="Sign out"
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-border bg-surface hover:bg-semantic-error-bg hover:text-semantic-error text-xs font-bold text-text-secondary flex items-center gap-1.5 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <Link
              href="/auth/login"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <Lock className="h-3.5 w-3.5 text-emerald-300" />
              <span>Portal Sign In</span>
            </Link>
          )}
        </div>
      </header>

      {/* Body Layout */}
      <div className="flex flex-1 min-w-0">
        {/* Desktop Collapsible Sidebar */}
        {sidebarOpen && (
          <aside className="hidden lg:flex w-64 border-r border-border bg-surface shrink-0 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto overflow-x-hidden z-30">
            {SidebarContent}
          </aside>
        )}

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm"
            />
            <aside className="relative w-72 max-w-[85vw] bg-surface h-full overflow-y-auto overflow-x-hidden z-50 shadow-2xl border-r border-border">
              {SidebarContent}
            </aside>
          </div>
        )}

        {/* Main Workspace Container */}
        <main
          id="main-content"
          className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8"
        >
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
