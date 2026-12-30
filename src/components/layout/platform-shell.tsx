"use client";

import React, { useMemo, useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { usePathname, useRouter } from "next/navigation";
import { WifiOff, RefreshCw } from "lucide-react";
import { usePlatform } from "@/context/platform-context";
import {
  isRolePermittedForPath,
  matchProtectedRoute,
  normalizeUserRole,
} from "@/lib/rbac";
import {
  MAX_EXCEL_MODULES,
  formatModuleDisplayName,
  groupModulesByDepartment,
  roleNames,
  rolePaths,
} from "@/features/portal/model";
import {
  buildRecordCountByCategoryMap,
  getModuleUpdateStatus,
} from "@/features/portal/update-status";
import { updatePillClass } from "@/components/ui/update-status-badge";
import { PortalLoadingScreen } from "@/components/ui/portal-loading-screen";
import { usePortalQueries } from "@/features/queries/use-portal-queries";
import { useQuery } from "@tanstack/react-query";
import { fetchPortalJson } from "@/lib/query-client";
import {
  usePortalTheme,
  PortalIcon,
  type PortalIconName,
} from "@/components/landing/portal-theme";

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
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
    overview,
    branding,
    modules,
    categories,
    categoryById,
    refreshWorkspace,
    signOut,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
    isLoadingData,
    dataError,
    isOnline,
    networkError,
  } = usePlatform();

  const effectiveDeptScopeId =
    member?.role === "department_admin" ||
    member?.role === "coordinator" ||
    member?.role === "faculty"
      ? member.department_id
      : activeDepartmentId || null;

  const countsByCategory = useMemo(
    () => buildRecordCountByCategoryMap(overview, effectiveDeptScopeId),
    [overview, effectiveDeptScopeId]
  );

  const { theme, toggleTheme } = usePortalTheme();
  const { openCount: openQueriesCount, resolvedCount: resolvedQueriesCount } =
    usePortalQueries({
      enabled:
        sessionStatus === "authenticated" &&
        !isStandalonePortalPage &&
        !isAuthPage &&
        pathname !== "/unauthorized",
    });
  const attentionQueriesCount =
    member?.role === "coordinator" || member?.role === "faculty"
      ? openQueriesCount
      : openQueriesCount + resolvedQueriesCount;

  // Approval inbox for the signed-in person (items waiting for them + items returned to them).
  const inboxEnabled =
    Boolean(member) && !isAuthPage && !isStandalonePortalPage && pathname !== "/unauthorized";
  const inboxQuery = useQuery({
    queryKey: ["portal", "pipeline", "inbox", { userId: member?.user_id || "", cycle: activeCycleId || "" }],
    enabled: inboxEnabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      if (activeCycleId) qs.set("cycle", activeCycleId);
      return fetchPortalJson<{
        reviewGroups?: Array<{ ids: string[] }>;
        returnedGroups?: Array<{ ids: string[] }>;
      }>(`/api/portal/pipeline?${qs.toString()}`, signal);
    },
  });
  const inboxWaiting = (inboxQuery.data?.reviewGroups || []).reduce((n, g) => n + (g.ids?.length || 0), 0);
  const inboxReturned = (inboxQuery.data?.returnedGroups || []).reduce((n, g) => n + (g.ids?.length || 0), 0);
  const inboxTotal = inboxWaiting + inboxReturned + attentionQueriesCount;
  const inboxSignature = `${inboxWaiting}-${inboxReturned}-${attentionQueriesCount}`;
  const [dismissedInbox, setDismissedInbox] = useState("");

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sidebarModuleQuery, setSidebarModuleQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  // Excel sheet pages open in a full-width view (no top bar, menu or footer) on every dashboard.
  const isSheetPage = pathname.startsWith("/workbooks/") || pathname.startsWith("/portal/");
  const [sheetFocus, setSheetFocus] = useState(true);
  const sheetFocusActive = isSheetPage && sheetFocus;
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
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

  const role = member?.role;
  // Developer sees everything Super Admin sees (owner decision, 2026-12-06).
  const adminRole = role === "developer" ? "super_admin" : role;
  const isDeveloperLoginGate = pathname === "/developer" && role !== "developer";
  const matchedProtectedRule = useMemo(
    () =>
      !isAuthPage && pathname !== "/unauthorized"
        ? matchProtectedRoute(pathname)
        : null,
    [isAuthPage, pathname]
  );
  const normalizedRole = normalizeUserRole(role);
  const isUnauthenticatedProtectedRoute =
    Boolean(matchedProtectedRule) &&
    sessionStatus === "unauthenticated" &&
    !isDeveloperLoginGate;
  const isUnauthorizedRoleRoute =
    Boolean(matchedProtectedRule) &&
    sessionStatus === "authenticated" &&
    Boolean(normalizedRole) &&
    !isDeveloperLoginGate &&
    !isRolePermittedForPath(normalizedRole!, pathname);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isUnauthenticatedProtectedRoute && matchedProtectedRule) {
      const target = `${window.location.pathname}${window.location.search}`;
      window.location.replace(
        `${matchedProtectedRule.login}?next=${encodeURIComponent(target)}`
      );
      return;
    }
    if (isUnauthorizedRoleRoute) {
      window.location.replace("/unauthorized");
    }
  }, [isUnauthenticatedProtectedRoute, isUnauthorizedRoleRoute, matchedProtectedRule]);

  const activeWorkbookCode = useMemo(() => {
    if (pathname.startsWith("/workbooks/")) {
      return decodeURIComponent(
        pathname.slice("/workbooks/".length).split("/")[0] || ""
      ).toUpperCase();
    }
    if (pathname.startsWith("/portal/")) {
      const catId = decodeURIComponent(
        pathname.slice("/portal/".length).split("/")[0] || ""
      );
      return (categoryById(catId)?.module || "").toUpperCase();
    }
    return "";
  }, [pathname, categoryById]);

  const deptById = useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );

  const showDeptTagsInNav =
    (adminRole === "super_admin" || role === "dean") && !activeDepartmentId;

  const activeCycleLabel =
    cycles.find((c) => c.id === activeCycleId)?.name ||
    (activeCycleId === "" && member ? "All Cycles" : branding.academicYear);

  const navWorkbooks = useMemo(
    () =>
      modules.map((m) => {
        const modCats = categories.filter(
          (c) => c.module === m.code && !(role === "faculty" && isCalculationSheet(c)) // only what they fill
        );
        const updateStatus = getModuleUpdateStatus(modCats, countsByCategory);
        const deptIds = Array.isArray(m.departmentIds) ? m.departmentIds : [];
        const deptSearchText = deptIds
          .map((id) => {
            const d = deptById.get(id);
            return d ? `${d.code} ${d.name}` : "";
          })
          .join(" ");
        return {
          code: m.code,
          name: formatModuleDisplayName(
            m,
            departments,
            adminRole === "super_admin" || role === "dean" ? false : showDeptTagsInNav
          ),
          departmentIds: deptIds,
          deptSearchText,
          weight: m.weight > 0 ? `${m.weight}%` : `${m.count} sh`,
          sheets: m.count,
          href: `/workbooks/${encodeURIComponent(m.code)}`,
          updateStatus,
        };
      }),
    [modules, categories, countsByCategory, deptById, departments, role, adminRole, showDeptTagsInNav]
  );

  const filteredWorkbooks = useMemo(
    () =>
      sidebarModuleQuery.trim().length > 0
        ? navWorkbooks.filter((item) =>
            `${item.code} ${item.name} ${item.deptSearchText}`
              .toLowerCase()
              .includes(sidebarModuleQuery.trim().toLowerCase())
          )
        : navWorkbooks,
    [navWorkbooks, sidebarModuleQuery]
  );

  const isInstitutionalSidebar = adminRole === "super_admin" || role === "dean";
  const sidebarDeptGroups = useMemo(
    () =>
      isInstitutionalSidebar
        ? groupModulesByDepartment(
            filteredWorkbooks,
            departments,
            activeDepartmentId || null
          )
        : [],
    [isInstitutionalSidebar, filteredWorkbooks, departments, activeDepartmentId]
  );

  const searchResults = useMemo(() => {
    if (!searchFocused) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return categories
      .filter((c) =>
        `${c.module} ${c.name} ${c.description}`.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [categories, searchFocused, searchQuery]);

  if (isStandalonePortalPage) {
    return <>{children}</>;
  }

  if (
    (sessionStatus === "loading" ||
      isUnauthenticatedProtectedRoute ||
      isUnauthorizedRoleRoute) &&
    !isAuthPage &&
    pathname !== "/unauthorized"
  ) {
    return (
      <PortalLoadingScreen
        institutionName={branding.institutionName}
        academicYear={branding.portalName}
        onRetry={() => void refreshWorkspace()}
      />
    );
  }

  if (isAuthPage || isDeveloperLoginGate) {
    return (
      <main id="main-content" className="min-h-screen bg-canvas text-text-primary">
        {children}
      </main>
    );
  }

  const navPortals = (
    [
      {
        name: "Super Admin Hub",
        href: "/super-admin",
        icon: "shield",
        badgeCount: adminRole === "super_admin" ? attentionQueriesCount : 0,
        visible: !role || adminRole === "super_admin",
      },
      {
        name: "Dean Monitoring",
        href: "/dean",
        icon: "cap",
        badgeCount: role === "dean" ? attentionQueriesCount : 0,
        visible: !role || role === "dean",
      },
      {
        name: "Department Admin",
        href: "/department-admin",
        icon: "inst",
        badgeCount: role === "department_admin" ? attentionQueriesCount : 0,
        visible: !role || role === "department_admin",
      },
      {
        name: "Coordinator Space",
        href: "/coordinator",
        icon: "users",
        badgeCount: role === "coordinator" ? openQueriesCount : 0,
        visible: !role || role === "coordinator" || role === "department_admin",
      },
      {
        name: "Faculty Space",
        href: "/faculty",
        icon: "doc",
        badgeCount: role === "faculty" ? openQueriesCount : 0,
        visible:
          !role ||
          role === "faculty" ||
          role === "coordinator" ||
          role === "department_admin",
      },
      {
        name: "Developer Console",
        href: "/developer",
        icon: "code",
        badgeCount: 0,
        visible: role === "developer",
      },
    ] satisfies Array<{
      name: string;
      href: string;
      icon: PortalIconName;
      badgeCount: number;
      visible: boolean;
    }>
  ).filter((p) => p.visible);

  const navGovernance = (
    [
      {
        name: "Analytics & Reports",
        href: "/analytics",
        icon: "chart",
        badge: member ? `${coveredCategoriesCount}/${totalInputCategoriesCount}` : undefined,
        visible: true,
      },
      {
        name: "Supporting Evidence",
        href: "/evidence",
        icon: "doc",
        visible: true,
      },
      {
        name: "Approvals & Queries",
        href: "/approvals",
        icon: "check",
        badge: inboxTotal > 0 ? String(inboxTotal) : undefined,
        visible: true,
      },
      {
        name: "Activity & Audit Logs",
        href: "/audit-logs",
        icon: "cal",
        visible: true,
      },
      {
        name: "Excel & Database Manager",
        href: "/excel-manager",
        icon: "xl",
        visible: role === "super_admin" || role === "developer" || role === "dean",
      },
    ] satisfies Array<{
      name: string;
      href: string;
      icon: PortalIconName;
      badge?: string;
      visible: boolean;
    }>
  ).filter((g) => g.visible);

  const getBreadcrumb = () => {
    if (pathname === "/") return "Portal Gateway";
    if (pathname.startsWith("/developer")) return "Developer Console";
    if (pathname.startsWith("/super-admin")) return "Super Admin Hub";
    if (pathname.startsWith("/dean")) return "Dean Monitoring";
    if (pathname.startsWith("/department-admin")) return "Department Admin (HOD)";
    if (pathname.startsWith("/coordinator")) return "Coordinator Workspace";
    if (pathname.startsWith("/faculty")) return "Faculty Workspace";
    if (pathname.startsWith("/workbooks/")) {
      const code = pathname.split("/")[2]?.toUpperCase();
      return `${code || "Module"} Categories`;
    }
    if (pathname.startsWith("/portal/")) return "Category Workspace";
    if (pathname.startsWith("/analytics")) return "Analytics & Reports";
    if (pathname.startsWith("/evidence")) return "Supporting Evidence";
    if (pathname.startsWith("/approvals")) return "Approvals & Queries";
    if (pathname.startsWith("/audit-logs")) return "Activity & Audit Logs";
    if (pathname.startsWith("/excel-manager")) return "Excel & Database Manager";
    return "Workspace";
  };

  const SidebarContent = (
    <div className="flex w-full min-w-0 flex-col justify-between min-h-full p-4 space-y-6">
      <div className="space-y-6 min-w-0">
        {/* Workspaces Navigation */}
        <div>
          <p className="px-3 text-xs font-bold text-text-muted uppercase tracking-wider mb-2">
            Workspaces
          </p>
          <nav aria-label="Role workspaces" className="space-y-1">
            {navPortals.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setMobileDrawerOpen(false)}
                  className={`flex items-center justify-between min-h-[42px] rounded-[var(--r-sm)] px-3 py-2 text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-row-selected text-accent-text border-l-2 border-accent"
                      : "text-text-primary hover:bg-row-hover hover:text-accent-text"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`text-base shrink-0 ${
                        isActive ? "text-accent-display" : "text-text-muted"
                      }`}
                    >
                      <PortalIcon name={item.icon} />
                    </span>
                    <span className="truncate">{item.name}</span>
                  </div>
                  {item.badgeCount > 0 && (
                    <span
                      className="text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums border bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning shrink-0"
                      title={`${item.badgeCount} active query notification(s)`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Admin-Added Excel Modules Navigation */}
        <div>
          <div className="flex items-center justify-between px-3 mb-2">
            <p className="text-xs font-bold text-text-muted uppercase tracking-wider">
              Excel Modules
            </p>
            <span
              title={`${modules.length} of ${MAX_EXCEL_MODULES} Excel modules (${categories.length} worksheets)`}
              className="text-xs font-bold text-badge-fg bg-badge-bg px-2 py-0.5 rounded-full tabular-nums"
            >
              {modules.length}/{MAX_EXCEL_MODULES}
            </span>
          </div>
          {navWorkbooks.length === 0 ? (
            <div className="px-3 py-2.5 rounded-[var(--r-sm)] border border-border bg-bg-2 text-xs text-text-muted space-y-2">
              <p>No Excel modules added yet.</p>
              {adminRole === "super_admin" && (
                <Link
                  href="/super-admin"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="inline-flex items-center gap-1.5 font-bold text-accent-text hover:underline"
                >
                  <PortalIcon name="xl" />
                  <span>Add Excel File →</span>
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {navWorkbooks.length > 6 && (
                <div className="px-1">
                  <input
                    type="search"
                    value={sidebarModuleQuery}
                    onChange={(e) => setSidebarModuleQuery(e.target.value)}
                    placeholder={`Filter ${navWorkbooks.length} modules...`}
                    aria-label="Filter sidebar Excel modules"
                    className="nirf-input min-h-[34px] py-1 px-2.5 text-xs"
                  />
                </div>
              )}
              <nav
                aria-label="Excel modules"
                className="space-y-2 max-h-[38vh] overflow-y-auto pr-1"
              >
                {isInstitutionalSidebar ? (
                  sidebarDeptGroups.map((group) => (
                    <div key={group.key} className="space-y-1">
                      <div className="sticky top-0 z-10 flex items-center justify-between gap-1.5 bg-panel px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-accent-text border-b border-border/60">
                        <span className="truncate" title={group.label}>
                          {group.label}
                        </span>
                        <span className="shrink-0 tabular-nums text-text-muted">
                          {group.modules.length}
                        </span>
                      </div>
                      {group.modules.map((item) => {
                        const isActive =
                          activeWorkbookCode !== "" &&
                          activeWorkbookCode === item.code.toUpperCase();
                        return (
                          <Link
                            key={`${group.key}::${item.code}`}
                            href={item.href}
                            prefetch={false}
                            aria-current={isActive ? "page" : undefined}
                            onClick={() => setMobileDrawerOpen(false)}
                            className={`flex items-center justify-between gap-2 min-w-0 min-h-[40px] rounded-[var(--r-sm)] px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                              isActive
                                ? "bg-row-selected text-accent-text border-l-2 border-accent"
                                : "text-text-primary hover:bg-row-hover hover:text-accent-text"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-xs font-mono font-bold shrink-0 ${
                                  isActive
                                    ? "bg-badge-bg text-badge-fg"
                                    : "bg-panel-2 border border-border text-accent-text"
                                }`}
                              >
                                {item.code}
                              </span>
                              <span className="truncate">{item.name}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {member && item.updateStatus.totalCount > 0 && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full border text-[10px] font-bold tabular-nums ${updatePillClass(
                                    item.updateStatus.state
                                  )}`}
                                  title={`${item.updateStatus.label} (${item.updateStatus.updatedCount}/${item.updateStatus.totalCount} sheets updated)`}
                                >
                                  {item.updateStatus.updatedCount}/{item.updateStatus.totalCount}
                                </span>
                              )}
                              <span
                                className={`text-xs font-bold tabular-nums ${
                                  isActive ? "text-accent-text" : "text-text-muted"
                                }`}
                              >
                                {item.weight}
                              </span>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  ))
                ) : (
                  filteredWorkbooks.map((item) => {
                    const isActive =
                      activeWorkbookCode !== "" &&
                      activeWorkbookCode === item.code.toUpperCase();
                    return (
                      <Link
                        key={item.code}
                        href={item.href}
                        prefetch={false}
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => setMobileDrawerOpen(false)}
                        className={`flex items-center justify-between gap-2 min-w-0 min-h-[42px] rounded-[var(--r-sm)] px-3 py-2 text-xs font-semibold transition-colors ${
                          isActive
                            ? "bg-row-selected text-accent-text border-l-2 border-accent"
                            : "text-text-primary hover:bg-row-hover hover:text-accent-text"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-xs font-mono font-bold shrink-0 ${
                              isActive
                                ? "bg-badge-bg text-badge-fg"
                                : "bg-panel-2 border border-border text-accent-text"
                            }`}
                          >
                            {item.code}
                          </span>
                          <span className="truncate">{item.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {member && item.updateStatus.totalCount > 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded-full border text-[10px] font-bold tabular-nums ${updatePillClass(
                                item.updateStatus.state
                              )}`}
                              title={`${item.updateStatus.label} (${item.updateStatus.updatedCount}/${item.updateStatus.totalCount} sheets updated)`}
                            >
                              {item.updateStatus.updatedCount}/{item.updateStatus.totalCount}
                            </span>
                          )}
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              isActive ? "text-accent-text" : "text-text-muted"
                            }`}
                          >
                            {item.weight}
                          </span>
                        </div>
                      </Link>
                    );
                  })
                )}
              </nav>
            </div>
          )}
        </div>

        {/* Governance & Reporting Navigation */}
        <div>
          <p className="px-3 text-xs font-bold text-text-muted uppercase tracking-wider mb-2">
            Reporting &amp; Audit
          </p>
          <nav aria-label="Reporting and audit" className="space-y-1">
            {navGovernance.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setMobileDrawerOpen(false)}
                  className={`flex items-center justify-between min-h-[42px] rounded-[var(--r-sm)] px-3 py-2 text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-row-selected text-accent-text border-l-2 border-accent"
                      : "text-text-primary hover:bg-row-hover hover:text-accent-text"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`text-base shrink-0 ${
                        isActive ? "text-accent-display" : "text-text-muted"
                      }`}
                    >
                      <PortalIcon name={item.icon} />
                    </span>
                    <span className="truncate">{item.name}</span>
                  </div>
                  {item.badge && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full tabular-nums bg-panel-2 border border-border text-accent-text">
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
        <div className="rounded-[var(--r-md)] border border-border-strong bg-bg-2 p-4 space-y-2.5">
          {member && (
            <div className="md:hidden space-y-1.5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-text-muted">
                Active Cycle
              </label>
              <select
                aria-label="Mobile Assessment Cycle"
                value={activeCycleId}
                onChange={(e) => setActiveCycleId(e.target.value)}
                className="nirf-input min-h-[36px] text-xs font-semibold py-1"
              >
                <option value="">All Cycles</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-accent-text truncate">
              {activeCycleLabel}
            </span>
            <span className="text-accent-display shrink-0">
              <PortalIcon name="lock" />
            </span>
          </div>
          <p className="font-display text-sm font-semibold text-text-primary leading-snug">
            {branding.institutionName}
          </p>
          <p className="text-xs text-text-muted">
            {modules.length} Excel Module{modules.length === 1 ? "" : "s"} · {categories.length} Sheet{categories.length === 1 ? "" : "s"}
          </p>
          <Link
            href={
              member
                ? modules[0]
                  ? `/workbooks/${encodeURIComponent(modules[0].code)}`
                  : adminRole === "super_admin"
                  ? "/super-admin"
                  : "/analytics"
                : "/auth/login"
            }
            onClick={() => setMobileDrawerOpen(false)}
            className="nirf-btn nirf-btn-primary w-full text-xs"
          >
            <PortalIcon name={member ? "dl" : "lock"} />
            <span>
              {member
                ? modules[0]
                  ? "Open Excel Dashboards"
                  : adminRole === "super_admin"
                  ? "Add Excel File"
                  : "Open Analytics"
                : "Sign In to Workspace"}
            </span>
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-text-primary">
      {isSheetPage && (
        <button
          type="button"
          onClick={() => {
            // Go back to the previous page; if this tab opened the sheet directly, go to the dashboard.
            if (window.history.length > 1) router.back();
            else router.push(role ? rolePaths[role] : "/");
          }}
          aria-label="Go back"
          title="Go back"
          className={`no-print fixed ${
            sheetFocusActive ? "top-4" : "bottom-20"
          } left-4 z-50 inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-border-strong bg-panel text-xs font-bold text-accent-display shadow-donezo hover:border-accent transition-colors`}
        >
          <span aria-hidden="true" className="text-base leading-none">←</span>
          <span>Back</span>
        </button>
      )}

      {isSheetPage && (
        <button
          type="button"
          onClick={() => setSheetFocus(!sheetFocus)}
          aria-label={sheetFocusActive ? "Show menu and top bar" : "Open full-width sheet view"}
          title={sheetFocusActive ? "Show menu and top bar" : "Full-width sheet view"}
          className="no-print fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-border-strong bg-panel text-xs font-bold text-accent-display shadow-donezo hover:border-accent transition-colors"
        >
          <PortalIcon name={sheetFocusActive ? "menu" : "grid"} />
          <span>{sheetFocusActive ? "Menu" : "Full view"}</span>
        </button>
      )}

      {/* Top Enterprise Header */}
      {!sheetFocusActive && (
      <header className="no-print sticky top-0 z-40 flex min-h-16 items-center justify-between border-b border-border bg-panel px-4 sm:px-6 py-2 gap-3">
        {/* Left: Sidebar Toggle, Mobile Drawer Button, Branding & Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0 lg:shrink-0">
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
            className="min-w-[44px] min-h-[44px] rounded-[var(--r-sm)] border border-border bg-panel-2 hover:border-border-strong text-accent-display flex items-center justify-center shrink-0 transition-colors"
          >
            <PortalIcon name={mobileDrawerOpen ? "arrow" : "menu"} />
          </button>

          <Link href={role ? rolePaths[role] : "/"} className="flex items-center gap-2.5 min-w-0">
            <span className="h-9 w-9 rounded-full border border-border-strong overflow-hidden shrink-0 bg-panel-2 flex items-center justify-center">
              <Image
                src="/images/mit-logo.png"
                alt="Maharaja Institute of Technology Mysore logo"
                width={36}
                height={36}
              />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-xs sm:text-[13px] font-semibold tracking-[0.01em] text-text-primary leading-tight lg:whitespace-nowrap">
                  {branding.institutionName}
                </span>
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-text-muted">
                <span>Engineering Portal</span>
                <span aria-hidden="true">›</span>
                <span className="font-semibold text-accent-text truncate max-w-[180px]">
                  {getBreadcrumb()}
                </span>
              </div>
            </div>
          </Link>
        </div>

        {/* Center: Global Category Search */}
        <div className="hidden md:block relative flex-1 min-w-[170px] max-w-[230px] xl:max-w-[260px]">
          <div className="relative">
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search uploaded Excel categories"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Jump to any uploaded Excel sheet..."
              className="nirf-input pl-3 pr-12 text-xs min-h-[40px]"
            />
            <span className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
              <kbd className="text-[11px] font-mono text-text-muted bg-panel px-1.5 py-0.5 rounded border border-border">
                ⌘F
              </kbd>
            </span>
          </div>

          {searchFocused && searchResults.length > 0 && (
            <div className="absolute left-0 right-0 mt-2 rounded-[var(--r-md)] border border-border-strong bg-panel shadow-donezo p-2 z-50 max-h-80 overflow-y-auto">
              <div className="flex items-center justify-between px-2 py-1 text-xs font-bold text-text-muted">
                <span>Matching Source Categories</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchFocused(false);
                  }}
                  className="text-accent-text hover:underline"
                >
                  Close
                </button>
              </div>
              {searchResults.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/workbooks/${cat.module}?category=${encodeURIComponent(cat.id)}`}
                  prefetch={false}
                  onClick={() => setSearchFocused(false)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--r-sm)] hover:bg-row-hover text-xs transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-accent-text">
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
                  <span className="text-text-muted shrink-0">
                    <PortalIcon name="chev" />
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Right: Scoped Filters, Theme Toggle, Status & User Account */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {member && (
            <div className="hidden md:flex items-center gap-2">
              <select
                aria-label="Active Assessment Cycle"
                value={activeCycleId}
                onChange={(e) => setActiveCycleId(e.target.value)}
                className="nirf-input min-h-[40px] w-auto max-w-[130px] text-xs font-semibold py-1"
              >
                <option value="">All Cycles</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              {(adminRole === "super_admin" || member.role === "dean") && (
                <select
                  aria-label="Department Filter"
                  value={activeDepartmentId}
                  onChange={(e) => setActiveDepartmentId(e.target.value)}
                  className="nirf-input min-h-[40px] w-auto max-w-[140px] text-xs font-semibold py-1"
                >
                  <option value="">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Theme Toggle (synced with Landing & Login via nirf-theme) */}
          <button
            type="button"
            onClick={(e) => toggleTheme(e)}
            aria-pressed={theme === "dark"}
            aria-label={
              theme === "dark"
                ? "Dark theme on, switch to light"
                : "Light theme on, switch to dark"
            }
            className="min-w-[44px] min-h-[44px] rounded-[var(--r-sm)] border border-border bg-panel-2 hover:border-border-strong text-accent-display flex items-center justify-center transition-colors text-lg"
          >
            <PortalIcon name={theme === "dark" ? "moon" : "sun"} />
          </button>

          {/* System Health / Notifications Trigger (Super Admin Only) */}
          {adminRole === "super_admin" && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setStatusPopoverOpen(!statusPopoverOpen)}
                aria-label="System connection and status details"
                aria-expanded={statusPopoverOpen}
                className="min-w-[44px] min-h-[44px] rounded-[var(--r-sm)] border border-border bg-panel-2 hover:border-border-strong text-accent-display flex items-center justify-center relative transition-colors"
              >
                <PortalIcon name="shield" />
                <span
                  className={`absolute top-2 right-2 w-2 h-2 rounded-full ${
                    sessionStatus === "authenticated"
                      ? "bg-semantic-success"
                      : "bg-semantic-warning"
                  }`}
                />
              </button>

              {statusPopoverOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-[var(--r-md)] border border-border-strong bg-panel p-4 shadow-donezo z-50 text-xs space-y-3">
                  <div className="flex items-center justify-between border-b border-border pb-2">
                    <span className="font-bold text-text-primary">
                      Workspace &amp; Backend Status
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshWorkspace()}
                      className="text-accent-text hover:underline font-semibold"
                    >
                      {isLoadingData ? "Refreshing…" : "Refresh"}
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
          )}

          {/* User Account with Role Badge / Login CTA */}
          {member ? (
            <div className="flex items-center gap-2.5 pl-2 border-l border-border">
              <div className="hidden lg:flex flex-col items-end">
                <p className="text-xs font-bold text-text-primary leading-tight">
                  {member.full_name}
                </p>
                <span className="mt-0.5 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-badge-bg text-badge-fg">
                  {roleNames[member.role]}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label="Sign out"
                className="nirf-btn nirf-btn-danger min-h-[40px] px-3 text-xs"
              >
                <PortalIcon name="lock" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <Link
              href="/auth/login"
              className="nirf-btn nirf-btn-primary min-h-[40px] px-3.5 text-xs"
            >
              <PortalIcon name="lock" />
              <span>Portal Sign In</span>
            </Link>
          )}
        </div>
      </header>
      )}

      {/* Body Layout */}
      <div className="flex flex-1 min-w-0">
        {/* Desktop Collapsible Sidebar */}
        {sidebarOpen && !sheetFocusActive && (
          <aside className="no-print hidden lg:flex w-64 border-r border-border bg-panel shrink-0 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto overflow-x-hidden z-30">
            {SidebarContent}
          </aside>
        )}

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="no-print fixed inset-0 z-50 lg:hidden flex">
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0"
              style={{ backgroundColor: "var(--overlay)" }}
            />
            <aside className="relative w-72 max-w-[85vw] bg-panel h-full overflow-y-auto overflow-x-hidden z-50 shadow-donezo border-r border-border">
              {SidebarContent}
            </aside>
          </div>
        )}

        {/* Main Workspace Container */}
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <main id="main-content" className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
            <div className="mx-auto max-w-7xl">
              {(!isOnline ||
                Boolean(networkError) ||
                sessionStatus === "backend_unavailable") &&
              pathname !== "/unauthorized" ? (
                <div
                  role="alert"
                  className="mx-auto my-8 max-w-xl rounded-[var(--r-md)] border border-border-strong bg-panel p-8 text-center shadow-donezo space-y-4"
                >
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-semantic-warning-bg text-semantic-warning border border-semantic-warning-border">
                    <WifiOff className="h-7 w-7" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-semantic-warning">
                      {isOnline ? "Connection Interrupted" : "Offline"}
                    </p>
                    <h2 className="font-display text-2xl font-semibold text-text-primary">
                      Network Issue Detected
                    </h2>
                    <p className="text-sm text-text-muted leading-relaxed">
                      {networkError ||
                        dataError ||
                        "Unable to reach the NIRF portal service right now. Please check your internet connection and retry."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      disabled={isLoadingData}
                      onClick={() => void refreshWorkspace()}
                      className="nirf-btn nirf-btn-primary text-xs inline-flex items-center gap-2"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${isLoadingData ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                      <span>{isLoadingData ? "Retrying…" : "Retry Connection"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="nirf-btn nirf-btn-secondary text-xs"
                    >
                      Reload Page
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {inboxEnabled &&
                    inboxTotal > 0 &&
                    !pathname.startsWith("/approvals") &&
                    dismissedInbox !== inboxSignature && (
                      <div
                        role="status"
                        className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg px-4 py-3 text-xs text-semantic-warning"
                      >
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                          <span aria-hidden="true">🔔</span>
                          {inboxWaiting > 0 && (
                            <span>
                              {inboxWaiting} item{inboxWaiting === 1 ? "" : "s"} waiting for your approval
                            </span>
                          )}
                          {inboxReturned > 0 && (
                            <span>
                              {inboxWaiting > 0 ? "· " : ""}
                              {inboxReturned} item{inboxReturned === 1 ? "" : "s"} returned to you with a message
                            </span>
                          )}
                          {attentionQueriesCount > 0 && (
                            <span>
                              {inboxWaiting + inboxReturned > 0 ? "· " : ""}
                              {attentionQueriesCount} sheet quer{attentionQueriesCount === 1 ? "y needs" : "ies need"} your attention
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Link href="/approvals" className="nirf-btn nirf-btn-primary text-xs min-h-[36px]">
                            Open Approvals &amp; Queries →
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDismissedInbox(inboxSignature)}
                            aria-label="Hide this message"
                            className="min-w-[36px] min-h-[36px] rounded-[var(--r-sm)] font-bold hover:bg-row-hover"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    )}
                  {children}
                </>
              )}
            </div>
          </main>

          {/* Dark-strip Footer (always dark in both themes) */}
          {!sheetFocusActive && (
          <footer className="no-print nirf-dark-strip border-t border-border flex flex-wrap items-center justify-between gap-3">
            <div className="px-6 py-3 flex flex-wrap items-center gap-4 text-xs">
              <span className="font-semibold">
                {branding.institutionName}
              </span>
              <span className="opacity-75">
                NIRF Engineering Data Portal · {activeCycleLabel}
              </span>
            </div>
            <div className="nirf-wedge">
              <span className="text-[11px] font-bold tracking-[0.16em]">
                QUALITY · EXCELLENCE · TRANSPARENCY
              </span>
            </div>
          </footer>
          )}
        </div>
      </div>
    </div>
  );
}
