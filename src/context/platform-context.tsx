"use client";

import React, {
  createContext,
  useContext,
  useMemo,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { usePathname } from "next/navigation";
import { QueryClientProvider } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { getPortalQueryClient } from "@/lib/query-client";
import { facultySheetIds, isCalculationSheet } from "@/features/portal/calculation-sheets";
import { buildRecordCountByCategoryMap, getCategoryUpdateStatus } from "@/features/portal/update-status";
import {
  Membership,
  Role,
  PortalModule,
  Category,
  filterModulesAndCategoriesForCoordinator,
  filterModulesAndCategoriesForDepartment,
  filterOverviewByVisibleCategories,
  sortCategoriesOrderWise,
  sortModulesOrderWise,
} from "@/features/portal/model";
import {
  PlatformBranding,
  initialBranding,
  ThemePalette,
} from "@/features/developer/configuration-store";
import {
  CalculationEngine,
  WeightedScoreResult,
} from "@/formula-engine/calculation-engine";
import {
  DEFAULT_PIPELINE_SETTINGS,
  normalizePipelineSettings,
  type PipelineSettings,
} from "@/features/portal/pipeline";

export type SessionStatus =
  | "loading"
  | "authenticated"
  | "unauthenticated"
  | "backend_unavailable";

export interface PortalDepartment {
  id: string;
  code: string;
  name: string;
}

export interface PortalCycle {
  id: string;
  name: string;
  year: number;
}

export interface OverviewMetric {
  category_id: string;
  department_id: string | null;
  records: number;
  last_updated: string;
  /** Rows of a sheet this person cannot open, sent only because a calculation sheet depends on it. */
  source_only?: boolean;
}

export interface ServerAuditEvent {
  id: number;
  actor_id: string;
  actor_role: string;
  department_id: string | null;
  category_id: string | null;
  record_id: string | null;
  action: string;
  created_at: string;
  revision: number | null;
}

export interface ServerEvidenceItem {
  id: string;
  record_id: string | null;
  name: string;
  storage_path: string;
  created_by: string;
  created_at: string;
  category_id?: string | null;
  department_id?: string | null;
  cycle_id?: string | null;
  note?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  approval_stage?: string | null;
  rejection_reason?: string | null;
}

export interface ServerConfigRow {
  id: number;
  value: {
    institutionName?: string;
    portalName?: string;
    palette?: ThemePalette;
    academicYear?: string;
  };
  created_at: string;
}

interface PlatformContextType {
  sessionStatus: SessionStatus;
  backendConfigured: boolean;
  authError: string | null;
  member: Membership | null;
  email: string | null;
  departments: PortalDepartment[];
  cycles: PortalCycle[];
  activeCycleId: string;
  setActiveCycleId: (id: string) => void;
  activeDepartmentId: string;
  setActiveDepartmentId: (id: string) => void;
  overview: OverviewMetric[];
  auditLogs: ServerAuditEvent[];
  members: Membership[];
  evidence: ServerEvidenceItem[];
  assignments: Array<{ user_id: string; category_id: string }>;
  configHistory: ServerConfigRow[];
  modules: PortalModule[];
  categories: Category[];
  /** Every uploaded module and worksheet, ignoring the selected department (college-wide exports). */
  allModules: PortalModule[];
  allCategories: Category[];
  categoryById: (id: string) => Category | undefined;
  pipelineSettings: PipelineSettings;
  setPipelineSettings: (next: PipelineSettings) => void;
  branding: PlatformBranding;
  setPreviewPalette: (palette: ThemePalette) => void;
  refreshWorkspace: (opts?: { silent?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
  getScoreStatus: () => WeightedScoreResult;
  totalCommittedRecords: number;
  coveredCategoriesCount: number;
  totalInputCategoriesCount: number;
  isLoadingData: boolean;
  dataError: string | null;
  isOnline: boolean;
  networkError: string | null;
}

const PlatformContext = createContext<PlatformContextType | undefined>(undefined);

const CYCLE_STORAGE_KEY = "nirf_active_cycle_id";
const DEPT_STORAGE_KEY = "nirf_active_dept_id";
const ALL_CYCLES_SENTINEL = "__ALL__";

function readRawStoredCycle(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(CYCLE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function resolveStoredCycleId(): string {
  const raw = readRawStoredCycle();
  if (!raw || raw === ALL_CYCLES_SENTINEL) return "";
  return raw;
}

function readStoredDeptId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(DEPT_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function isClientSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!url || !anon) return false;
  if (
    url.includes("mock-local.supabase.co") ||
    url.includes("your-project.supabase.co") ||
    anon.includes("mock-") ||
    anon.includes("your-anon-key")
  ) {
    return false;
  }
  return true;
}

export function PlatformProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const queryClient = useMemo(() => getPortalQueryClient(), []);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("loading");
  const [backendConfigured, setBackendConfigured] = useState(isClientSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);
  const [member, setMember] = useState<Membership | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  const [departments, setDepartments] = useState<PortalDepartment[]>([]);
  const [cycles, setCycles] = useState<PortalCycle[]>([]);
  const [activeCycleId, setActiveCycleIdState] = useState("");
  const [activeDepartmentId, setActiveDepartmentIdState] = useState("");
  const activeCycleIdRef = useRef("");
  const activeDepartmentIdRef = useRef("");
  const [overview, setOverview] = useState<OverviewMetric[]>([]);
  const [auditLogs, setAuditLogs] = useState<ServerAuditEvent[]>([]);
  const [members, setMembers] = useState<Membership[]>([]);
  const [evidence, setEvidence] = useState<ServerEvidenceItem[]>([]);
  const [assignments, setAssignments] = useState<
    Array<{ user_id: string; category_id: string }>
  >([]);
  const [configHistory, setConfigHistory] = useState<ServerConfigRow[]>([]);
  const [dynamicModules, setDynamicModules] = useState<PortalModule[]>([]);
  const [dynamicCategories, setDynamicCategories] = useState<Category[]>([]);
  const [branding, setBranding] = useState<PlatformBranding>(initialBranding);
  const [pipelineSettings, setPipelineSettings] = useState<PipelineSettings>(
    DEFAULT_PIPELINE_SETTINGS
  );
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const pathname = usePathname();
  const initializedRef = useRef(false);
  const lastAuthMemberRef = useRef<Membership | null>(null);
  const inFlightWorkspaceRef = useRef<Promise<void> | null>(null);
  const lastWorkspaceDigestRef = useRef<string>("");
  const lastFetchedScopeRef = useRef<{ cycleId: string; deptId: string }>({
    cycleId: "",
    deptId: "",
  });
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  // Hydrate persisted cycle & department choices before initial fetch runs
  useEffect(() => {
    const savedCycle = resolveStoredCycleId();
    const savedDept = readStoredDeptId();
    if (savedCycle) {
      activeCycleIdRef.current = savedCycle;
      setActiveCycleIdState(savedCycle);
    }
    if (savedDept) {
      activeDepartmentIdRef.current = savedDept;
      setActiveDepartmentIdState(savedDept);
    }
  }, []);

  const setActiveCycleId = useCallback((id: string) => {
    activeCycleIdRef.current = id;
    setActiveCycleIdState(id);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(CYCLE_STORAGE_KEY, id || ALL_CYCLES_SENTINEL);
      } catch {
        // ignore storage restrictions
      }
    }
  }, []);

  const setActiveDepartmentId = useCallback((id: string) => {
    activeDepartmentIdRef.current = id;
    setActiveDepartmentIdState(id);
    if (typeof window !== "undefined") {
      try {
        if (id) window.localStorage.setItem(DEPT_STORAGE_KEY, id);
        else window.localStorage.removeItem(DEPT_STORAGE_KEY);
      } catch {
        // ignore storage restrictions
      }
    }
  }, []);

  const applyPaletteToDom = useCallback((palette: ThemePalette) => {
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-palette", palette);
    }
  }, []);

  const setPreviewPalette = useCallback(
    (palette: ThemePalette) => {
      applyPaletteToDom(palette);
      setBranding((prev) => ({ ...prev, palette }));
    },
    [applyPaletteToDom]
  );

  const checkBackendSessionOnly = useCallback(async () => {
    try {
      const sessionRes = await fetch("/api/portal?action=session", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      const sessionData = await sessionRes.json();
      setBackendConfigured(Boolean(sessionData.backendConfigured));
      setEmail(sessionData.email || null);
      if (!sessionData.backendConfigured) {
        setMember(null);
        setAuthError(sessionData.error || "Backend environment is not configured.");
        setSessionStatus("backend_unavailable");
      } else if (!sessionData.membership) {
        setMember(null);
        setAuthError(sessionData.error || "Sign in required.");
        setSessionStatus("unauthenticated");
      } else {
        lastAuthMemberRef.current = sessionData.membership;
        setMember(sessionData.membership);
        setAuthError(null);
        setSessionStatus("authenticated");
      }
    } catch {
      setSessionStatus((prev) => (prev === "loading" ? "unauthenticated" : prev));
      setNetworkError("Unable to reach the server. Check your internet connection and retry.");
    }
  }, []);

  const refreshWorkspace = useCallback(async (opts?: { silent?: boolean }) => {
    if (inFlightWorkspaceRef.current && opts?.silent) {
      return inFlightWorkspaceRef.current;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsOnline(false);
      setNetworkError("You are currently offline. Reconnect to the internet and retry.");
      return;
    }
    let workPromise: Promise<void> | null = null;
    workPromise = (async () => {
      if (!opts?.silent) {
        setIsLoadingData(true);
      }
      setDataError(null);
      setNetworkError(null);
      try {
      const rawStoredCycle = readRawStoredCycle();
      const isExplicitAll = rawStoredCycle === ALL_CYCLES_SENTINEL;
      const currentCycleChoice =
        activeCycleIdRef.current || (isExplicitAll ? "" : resolveStoredCycleId());
      const currentDeptChoice =
        lastAuthMemberRef.current?.department_id ||
        activeDepartmentIdRef.current ||
        readStoredDeptId();

      const qs = new URLSearchParams({
        action: "workspace",
        cycle: currentCycleChoice,
        department: currentDeptChoice,
        explicitAll: isExplicitAll ? "1" : "0",
      });

      const res = await fetch(`/api/portal?${qs.toString()}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });

      if (res.status === 503) {
        const errBody = await res.json().catch(() => ({}));
        setBackendConfigured(false);
        setMember(null);
        setAuthError(errBody.error || "Backend environment is not configured.");
        setNetworkError(errBody.error || "Backend database service is currently unavailable.");
        setSessionStatus("backend_unavailable");
        setDepartments([]);
        setCycles([]);
        setOverview([]);
        setAuditLogs([]);
        setMembers([]);
        setEvidence([]);
        return;
      }

      if (res.status === 401) {
        const errBody = await res.json().catch(() => ({}));
        setBackendConfigured(true);
        setMember(null);
        setAuthError(errBody.error || "Sign in required.");
        setNetworkError(null);
        setSessionStatus("unauthenticated");
        setDepartments([]);
        setCycles([]);
        setOverview([]);
        setAuditLogs([]);
        setMembers([]);
        setEvidence([]);
        return;
      }

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const msg = errBody.error || "Unable to reach workspace backend.";
        if (!opts?.silent || !initializedRef.current) {
          setDataError(msg);
          if (res.status >= 500) {
            setNetworkError(msg);
          }
        }
        return;
      }

      const data = await res.json();
      const activeMember: Membership = data.membership;
      const loadedDepts = (data.departments || []) as PortalDepartment[];
      const loadedCycles = (data.cycles || []) as PortalCycle[];
      const resolvedCycle = String(data.activeCycleId || "");
      const resolvedDept = String(data.activeDepartmentId || "");

      lastAuthMemberRef.current = activeMember;
      lastFetchedScopeRef.current = { cycleId: resolvedCycle, deptId: resolvedDept };

      setBackendConfigured(Boolean(data.backendConfigured ?? true));
      setEmail(data.email || null);
      setMember(activeMember);
      setAuthError(null);
      setSessionStatus("authenticated");
      setDepartments(loadedDepts);
      setCycles(loadedCycles);
      setAssignments(data.assignments || []);
      setConfigHistory(data.configHistory || []);
      setDynamicModules(Array.isArray(data.modules) ? data.modules : []);
      setDynamicCategories(Array.isArray(data.categories) ? data.categories : []);
      setOverview(Array.isArray(data.overview) ? data.overview : []);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
      setMembers(Array.isArray(data.members) ? data.members : []);
      setEvidence(Array.isArray(data.evidence) ? data.evidence : []);

      if (resolvedCycle && !isExplicitAll && activeCycleIdRef.current !== resolvedCycle) {
        setActiveCycleId(resolvedCycle);
      } else if (activeCycleIdRef.current !== resolvedCycle) {
        activeCycleIdRef.current = resolvedCycle;
        setActiveCycleIdState(resolvedCycle);
      }

      if (activeDepartmentIdRef.current !== resolvedDept) {
        if (activeMember.department_id) {
          activeDepartmentIdRef.current = resolvedDept;
          setActiveDepartmentIdState(resolvedDept);
        } else {
          setActiveDepartmentId(resolvedDept);
        }
      }

      if (data.pipelineSettings) {
        setPipelineSettings(normalizePipelineSettings(data.pipelineSettings));
      }
      if (data.config?.value) {
        const serverPalette: ThemePalette =
          data.config.value.palette === "navy" ? "navy" : "forest";
        applyPaletteToDom(serverPalette);
        setBranding((prev) => ({
          ...prev,
          institutionName:
            data.config.value.institutionName || prev.institutionName,
          portalName: data.config.value.portalName || prev.portalName,
          palette: serverPalette,
          academicYear: data.config.value.academicYear || prev.academicYear,
        }));
      }

      const nextDigest = `${resolvedCycle}:${resolvedDept}:${(data.modules || []).length}:${(data.overview || []).length}:${(data.overview || []).reduce((s: number, o: { records?: number }) => s + Number(o.records || 0), 0)}`;
      if (!opts?.silent || (lastWorkspaceDigestRef.current && lastWorkspaceDigestRef.current !== nextDigest)) {
        void queryClient.invalidateQueries({ queryKey: ["portal"] });
      }
      lastWorkspaceDigestRef.current = nextDigest;

      initializedRef.current = true;
      setNetworkError(null);
    } catch {
      if (!opts?.silent || !initializedRef.current) {
        const offlineMsg =
          typeof navigator !== "undefined" && !navigator.onLine
            ? "You are currently offline. Check your internet connection and retry."
            : "Unable to reach the backend service. Check your connection and retry.";
        setDataError(offlineMsg);
        setNetworkError(offlineMsg);
      }
    } finally {
      if (!opts?.silent) {
        setIsLoadingData(false);
      }
      if (inFlightWorkspaceRef.current === workPromise) {
        inFlightWorkspaceRef.current = null;
      }
    }
    })();
    inFlightWorkspaceRef.current = workPromise;
    return workPromise;
  }, [applyPaletteToDom, queryClient, setActiveCycleId, setActiveDepartmentId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    if (!navigator.onLine) {
      setNetworkError("You are currently offline. Check your internet connection and retry.");
    }
    const handleOffline = () => {
      setIsOnline(false);
      setNetworkError("Internet connection lost. Reconnect to continue loading live data.");
    };
    const handleOnline = () => {
      setIsOnline(true);
      setNetworkError(null);
      const currentPath = pathnameRef.current;
      const isPublic =
        currentPath === "/" ||
        currentPath === "/unauthorized" ||
        currentPath.startsWith("/auth") ||
        currentPath.endsWith("/login");
      if (!isPublic) {
        void refreshWorkspace({ silent: true });
      }
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [refreshWorkspace]);

  useEffect(() => {
    const isPublicOrLogin =
      pathname === "/" || pathname.startsWith("/auth") || pathname.endsWith("/login");
    if (pathname === "/" || pathname === "/unauthorized") {
      setSessionStatus((prev) => (prev === "loading" ? "unauthenticated" : prev));
      return;
    }
    if (isPublicOrLogin) {
      if (!initializedRef.current) {
        void checkBackendSessionOnly();
      }
      return;
    }
    if (!initializedRef.current) {
      void refreshWorkspace();
    }
  }, [pathname, checkBackendSessionOnly, refreshWorkspace]);

  // Continuously sync dashboard/module state when returning to or focusing a tab
  useEffect(() => {
    if (
      pathname === "/" ||
      pathname === "/unauthorized" ||
      pathname.startsWith("/auth") ||
      pathname.endsWith("/login")
    ) {
      return;
    }
    let lastSyncAt = Date.now();
    const triggerSilentRefresh = () => {
      if (document.visibilityState !== "visible") return;
      if (!initializedRef.current || !lastAuthMemberRef.current) return;
      const now = Date.now();
      if (now - lastSyncAt < 30_000) return;
      lastSyncAt = now;
      void refreshWorkspace({ silent: true });
    };
    window.addEventListener("focus", triggerSilentRefresh);
    document.addEventListener("visibilitychange", triggerSilentRefresh);

    let authUnsub: (() => void) | null = null;
    try {
      const supabase = createClient();
      const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
          initializedRef.current = false;
          lastAuthMemberRef.current = null;
          lastWorkspaceDigestRef.current = "";
          queryClient.clear();
          setMember(null);
          setSessionStatus("unauthenticated");
          return;
        }
        if (
          (event === "SIGNED_IN" || event === "USER_UPDATED") &&
          session?.user?.id &&
          lastAuthMemberRef.current &&
          lastAuthMemberRef.current.user_id !== session.user.id
        ) {
          queryClient.clear();
          void refreshWorkspace();
        }
      });
      authUnsub = () => sub.subscription.unsubscribe();
    } catch {
      // ignore if supabase client is mocked/unconfigured
    }

    return () => {
      window.removeEventListener("focus", triggerSilentRefresh);
      document.removeEventListener("visibilitychange", triggerSilentRefresh);
      authUnsub?.();
    };
  }, [pathname, queryClient, refreshWorkspace]);

  // Lightweight scoped refresh when filters change (1 combined request with AbortController)
  useEffect(() => {
    const activeMember = lastAuthMemberRef.current;
    if (!initializedRef.current || !activeMember) return;
    const effectiveDept = activeMember.department_id || activeDepartmentId;
    if (
      lastFetchedScopeRef.current.cycleId === activeCycleId &&
      lastFetchedScopeRef.current.deptId === effectiveDept
    ) {
      return;
    }
    lastFetchedScopeRef.current = { cycleId: activeCycleId, deptId: effectiveDept };

    const controller = new AbortController();
    const qs = new URLSearchParams({
      action: "scoped_data",
      cycle: activeCycleId,
      department: effectiveDept,
    });

    setOverview([]);
    setEvidence([]);
    setAuditLogs([]);

    void fetch(`/api/portal?${qs.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) {
          throw new Error(`HTTP_${r.status}`);
        }
        return r.json();
      })
      .then((j) => {
        if (!j || controller.signal.aborted) return;
        setNetworkError(null);
        setOverview(Array.isArray(j.overview) ? j.overview : []);
        setEvidence(Array.isArray(j.evidence) ? j.evidence : []);
        setAuditLogs(Array.isArray(j.auditLogs) ? j.auditLogs : []);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        lastFetchedScopeRef.current = { cycleId: "__RETRY__", deptId: "__RETRY__" };
        setNetworkError(
          typeof navigator !== "undefined" && !navigator.onLine
            ? "You are currently offline. Check your internet connection and retry."
            : "Unable to reach the server while switching filters. Check your connection and retry."
        );
      });

    return () => {
      controller.abort();
    };
  }, [activeCycleId, activeDepartmentId]);

  const signOut = useCallback(async () => {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // ignore if mock backend
    }
    initializedRef.current = false;
    lastAuthMemberRef.current = null;
    lastWorkspaceDigestRef.current = "";
    queryClient.clear();
    setMember(null);
    setSessionStatus("unauthenticated");
    window.location.assign("/auth/login");
  }, [queryClient]);

  // Calculations stay genuinely unavailable until verified component scores are computed
  const getScoreStatus = useCallback((): WeightedScoreResult => {
    return CalculationEngine.calculateCompositeScore({
      tlrScore: null,
      rpScore: null,
      goScore: null,
      oiScore: null,
      prScore: null,
    });
  }, []);

  const scopedModuleDeptId =
    member &&
    (member.role === "department_admin" ||
      member.role === "coordinator" ||
      member.role === "faculty")
      ? member.department_id
      : member &&
        (member.role === "super_admin" || member.role === "developer" || member.role === "dean") &&
        activeDepartmentId
      ? activeDepartmentId
      : null;

  const {
    visibleModules,
    visibleCategories,
    categoryMap,
    scopedOverview,
    totalCommittedRecords,
    coveredCategoriesCount,
    totalInputCategoriesCount,
  } = useMemo(() => {
    const isAssignedStaff = member?.role === "coordinator" || member?.role === "faculty";
    const myAssignedIds = isAssignedStaff
      ? assignments
          .filter((a) => a.user_id === member.user_id)
          .map((a) => a.category_id)
      : [];

    const { modules: filteredModules, categories: filteredCategories } = isAssignedStaff
      ? filterModulesAndCategoriesForCoordinator(
          dynamicModules,
          dynamicCategories,
          scopedModuleDeptId,
          member.role === "faculty" ? facultySheetIds(dynamicCategories, myAssignedIds) : myAssignedIds
        )
      : filterModulesAndCategoriesForDepartment(
          dynamicModules,
          dynamicCategories,
          scopedModuleDeptId
        );

    const vModules = sortModulesOrderWise(filteredModules);
    const vCategories = sortCategoriesOrderWise(filteredCategories, vModules);
    const cMap = new Map(vCategories.map((c) => [c.id, c]));
    const sOverview = filterOverviewByVisibleCategories(
      overview,
      vCategories,
      scopedModuleDeptId
    );
    const totalRecs = sOverview.reduce(
      (sum, item) => sum + Number(item.records || 0),
      0
    );
    const inputCats = vCategories.filter(
      (c) =>
        !["guidance", "analytics"].includes(c.view) &&
        !(member?.role === "faculty" && isCalculationSheet(c)) // nothing for them to fill
    );
    const withSources = [...sOverview, ...overview.filter((item) => item.source_only)];
    const counts = buildRecordCountByCategoryMap(withSources, scopedModuleDeptId);
    const coveredCount = inputCats.filter((c) => getCategoryUpdateStatus(c, counts).isUpdated).length;

    return {
      visibleModules: vModules,
      visibleCategories: vCategories,
      categoryMap: cMap,
      scopedOverview: withSources,
      totalCommittedRecords: totalRecs,
      coveredCategoriesCount: coveredCount,
      totalInputCategoriesCount: inputCats.length,
    };
  }, [member, assignments, dynamicModules, dynamicCategories, scopedModuleDeptId, overview]);

  const findCategoryById = useCallback(
    (id: string) => categoryMap.get(id),
    [categoryMap]
  );

  const contextValue = useMemo(
    () => ({
      sessionStatus,
      backendConfigured,
      authError,
      member,
      email,
      departments,
      cycles,
      activeCycleId,
      setActiveCycleId,
      activeDepartmentId,
      setActiveDepartmentId,
      overview: scopedOverview,
      auditLogs,
      members,
      evidence,
      assignments,
      configHistory,
      modules: visibleModules,
      categories: visibleCategories,
      allModules: dynamicModules,
      allCategories: dynamicCategories,
      categoryById: findCategoryById,
      pipelineSettings,
      setPipelineSettings,
      branding,
      setPreviewPalette,
      refreshWorkspace,
      signOut,
      getScoreStatus,
      totalCommittedRecords,
      coveredCategoriesCount,
      totalInputCategoriesCount,
      isLoadingData,
      dataError,
      isOnline,
      networkError,
    }),
    [
      sessionStatus,
      backendConfigured,
      authError,
      member,
      email,
      departments,
      cycles,
      activeCycleId,
      setActiveCycleId,
      activeDepartmentId,
      setActiveDepartmentId,
      scopedOverview,
      auditLogs,
      members,
      evidence,
      assignments,
      configHistory,
      visibleModules,
      visibleCategories,
      dynamicModules,
      dynamicCategories,
      findCategoryById,
      pipelineSettings,
      branding,
      setPreviewPalette,
      refreshWorkspace,
      signOut,
      getScoreStatus,
      totalCommittedRecords,
      coveredCategoriesCount,
      totalInputCategoriesCount,
      isLoadingData,
      dataError,
      isOnline,
      networkError,
    ]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <PlatformContext.Provider value={contextValue}>
        {children}
      </PlatformContext.Provider>
    </QueryClientProvider>
  );
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error("usePlatform must be used within a PlatformProvider");
  }
  return ctx;
}

export type { Role, Membership, PortalModule, Category };
