"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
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
  record_id: string;
  name: string;
  storage_path: string;
  created_by: string;
  created_at: string;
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
  categoryById: (id: string) => Category | undefined;
  branding: PlatformBranding;
  setPreviewPalette: (palette: ThemePalette) => void;
  refreshWorkspace: () => Promise<void>;
  signOut: () => Promise<void>;
  getScoreStatus: () => WeightedScoreResult;
  totalCommittedRecords: number;
  coveredCategoriesCount: number;
  totalInputCategoriesCount: number;
  isLoadingData: boolean;
  dataError: string | null;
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

export function PlatformProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("loading");
  const [backendConfigured, setBackendConfigured] = useState(false);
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
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const pathname = usePathname();
  const initializedRef = useRef(false);
  const lastAuthMemberRef = useRef<Membership | null>(null);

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

  const refreshWorkspace = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setIsLoadingData(true);
    }
    setDataError(null);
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
        setDepartments([]);
        setCycles([]);
        setOverview([]);
        setAuditLogs([]);
        setMembers([]);
        setEvidence([]);
        setIsLoadingData(false);
        return;
      }

      if (!sessionData.membership) {
        setMember(null);
        setAuthError(sessionData.error || "Sign in required.");
        setSessionStatus("unauthenticated");
        setDepartments([]);
        setCycles([]);
        setOverview([]);
        setAuditLogs([]);
        setMembers([]);
        setEvidence([]);
        setIsLoadingData(false);
        return;
      }

      const activeMember: Membership = sessionData.membership;
      lastAuthMemberRef.current = activeMember;
      setMember(activeMember);
      setAuthError(null);
      setSessionStatus("authenticated");

      const currentCycleChoice =
        activeCycleIdRef.current ||
        (readRawStoredCycle() === ALL_CYCLES_SENTINEL ? "" : resolveStoredCycleId());
      const currentDeptChoice =
        activeMember.department_id ||
        activeDepartmentIdRef.current ||
        readStoredDeptId();

      if (activeMember.department_id) {
        activeDepartmentIdRef.current = activeMember.department_id;
        setActiveDepartmentIdState(activeMember.department_id);
      }

      const query = `&cycle=${encodeURIComponent(currentCycleChoice)}&department=${encodeURIComponent(
        currentDeptChoice
      )}`;

      const isPrivilegedAdmin =
        activeMember.role === "super_admin" ||
        activeMember.role === "dean" ||
        activeMember.role === "department_admin";

      const [bootRes, ovRes, auditRes, memRes, evRes] = await Promise.all([
        fetch("/api/portal?action=bootstrap", { cache: "no-store" }),
        activeMember.role !== "developer"
          ? fetch(`/api/portal?action=overview${query}`, { cache: "no-store" })
          : Promise.resolve(null),
        fetch(`/api/portal?action=audit&page=0${query}`, { cache: "no-store" }),
        isPrivilegedAdmin
          ? fetch("/api/portal?action=members", { cache: "no-store" })
          : Promise.resolve(null),
        activeMember.role !== "developer"
          ? fetch(`/api/portal?action=evidence${query}`, { cache: "no-store" })
          : Promise.resolve(null),
      ]);

      let resolvedCycleAfterBoot = currentCycleChoice;
      let resolvedDeptAfterBoot = currentDeptChoice;

      if (bootRes.ok) {
        const boot = await bootRes.json();
        const loadedDepts = (boot.departments || []) as PortalDepartment[];
        const loadedCycles = (boot.cycles || []) as PortalCycle[];
        setDepartments(loadedDepts);
        setCycles(loadedCycles);
        setAssignments(boot.assignments || []);
        setConfigHistory(boot.configHistory || []);
        setDynamicModules(Array.isArray(boot.modules) ? boot.modules : []);
        setDynamicCategories(Array.isArray(boot.categories) ? boot.categories : []);
        if (boot.config?.value) {
          const serverPalette: ThemePalette =
            boot.config.value.palette === "navy" ? "navy" : "forest";
          applyPaletteToDom(serverPalette);
          setBranding((prev) => ({
            ...prev,
            institutionName:
              boot.config.value.institutionName || prev.institutionName,
            portalName: boot.config.value.portalName || prev.portalName,
            palette: serverPalette,
            academicYear: boot.config.value.academicYear || prev.academicYear,
          }));
        }

        // Validate persisted cycle choice against loaded DB cycles; default fresh sessions to latest cycle
        const rawStoredCycle = readRawStoredCycle();
        const isExplicitAllCycles = rawStoredCycle === ALL_CYCLES_SENTINEL;
        const storedCycleExists =
          Boolean(currentCycleChoice) &&
          loadedCycles.some((c) => c.id === currentCycleChoice);
        if (!isExplicitAllCycles && !storedCycleExists && loadedCycles.length > 0) {
          resolvedCycleAfterBoot = loadedCycles[0].id;
          setActiveCycleId(resolvedCycleAfterBoot);
        } else if (storedCycleExists && activeCycleIdRef.current !== currentCycleChoice) {
          setActiveCycleIdState(currentCycleChoice);
          activeCycleIdRef.current = currentCycleChoice;
        }

        if (!activeMember.department_id && currentDeptChoice) {
          const deptExists = loadedDepts.some((d) => d.id === currentDeptChoice);
          if (!deptExists) {
            resolvedDeptAfterBoot = "";
            setActiveDepartmentId("");
          }
        }
      } else {
        const bootErr = await bootRes.json().catch(() => ({}));
        setDataError(bootErr.error || "Unable to bootstrap workspace.");
      }

      const scopeChangedAfterBoot =
        resolvedCycleAfterBoot !== currentCycleChoice ||
        resolvedDeptAfterBoot !== currentDeptChoice;

      if (scopeChangedAfterBoot) {
        const syncedQuery = `&cycle=${encodeURIComponent(
          resolvedCycleAfterBoot
        )}&department=${encodeURIComponent(resolvedDeptAfterBoot)}`;
        const [ov2, audit2, ev2] = await Promise.all([
          activeMember.role !== "developer"
            ? fetch(`/api/portal?action=overview${syncedQuery}`, { cache: "no-store" })
            : Promise.resolve(null),
          fetch(`/api/portal?action=audit&page=0${syncedQuery}`, { cache: "no-store" }),
          activeMember.role !== "developer"
            ? fetch(`/api/portal?action=evidence${syncedQuery}`, { cache: "no-store" })
            : Promise.resolve(null),
        ]);
        if (ov2 && ov2.ok) {
          const ovData = await ov2.json();
          setOverview(ovData.data || []);
        } else if (activeMember.role !== "developer") {
          setOverview([]);
        }
        if (audit2.ok) {
          const aData = await audit2.json();
          setAuditLogs(aData.data || []);
        }
        if (ev2 && ev2.ok) {
          const eData = await ev2.json();
          setEvidence(eData.data || []);
        }
      } else {
        if (ovRes && ovRes.ok) {
          const ovData = await ovRes.json();
          setOverview(ovData.data || []);
        } else if (ovRes && !ovRes.ok) {
          setOverview([]);
        }

        if (auditRes.ok) {
          const aData = await auditRes.json();
          setAuditLogs(aData.data || []);
        }

        if (evRes && evRes.ok) {
          const eData = await evRes.json();
          setEvidence(eData.data || []);
        }
      }

      if (memRes && memRes.ok) {
        const mData = await memRes.json();
        setMembers(mData.data || []);
      }

      initializedRef.current = bootRes.ok;
    } catch {
      if (!opts?.silent || !initializedRef.current) {
        setDataError("Unable to reach the backend service. Please retry.");
      }
    } finally {
      if (!opts?.silent) {
        setIsLoadingData(false);
      }
    }
  }, [applyPaletteToDom, setActiveCycleId, setActiveDepartmentId]);

  useEffect(() => {
    if (pathname === "/") {
      // Landing page needs zero auth/workspace blocking requests
      setSessionStatus((prev) => (prev === "loading" ? "unauthenticated" : prev));
      return;
    }
    if (!initializedRef.current) {
      void refreshWorkspace();
    }
  }, [pathname, refreshWorkspace]);

  // Continuously sync dashboard/module state when returning to or focusing a tab
  useEffect(() => {
    if (pathname === "/") return;
    let lastSyncAt = Date.now();
    const triggerSilentRefresh = () => {
      if (document.visibilityState !== "visible") return;
      if (!initializedRef.current || !lastAuthMemberRef.current) return;
      const now = Date.now();
      if (now - lastSyncAt < 8000) return;
      lastSyncAt = now;
      void refreshWorkspace({ silent: true });
    };
    window.addEventListener("focus", triggerSilentRefresh);
    document.addEventListener("visibilitychange", triggerSilentRefresh);
    return () => {
      window.removeEventListener("focus", triggerSilentRefresh);
      document.removeEventListener("visibilitychange", triggerSilentRefresh);
    };
  }, [pathname, refreshWorkspace]);

  // Lightweight scoped refresh when filters change (re-fetches overview + audit + evidence strictly for selected cycle & dept)
  useEffect(() => {
    const activeMember = lastAuthMemberRef.current;
    if (!initializedRef.current || !activeMember) return;
    const query = `&cycle=${encodeURIComponent(activeCycleId)}&department=${encodeURIComponent(
      activeMember.department_id || activeDepartmentId
    )}`;
    let cancelled = false;
    if (activeMember.role !== "developer") {
      setOverview([]);
      setEvidence([]);
    }
    setAuditLogs([]);
    void Promise.all([
      activeMember.role !== "developer"
        ? fetch(`/api/portal?action=overview${query}`, { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
              if (!cancelled && j?.data) setOverview(j.data);
            })
        : Promise.resolve(),
      fetch(`/api/portal?action=audit&page=0${query}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!cancelled && j?.data) setAuditLogs(j.data);
        }),
      activeMember.role !== "developer"
        ? fetch(`/api/portal?action=evidence${query}`, { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
              if (!cancelled && j?.data) setEvidence(j.data);
            })
        : Promise.resolve(),
    ]);
    return () => {
      cancelled = true;
    };
  }, [activeCycleId, activeDepartmentId]);

  const signOut = async () => {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // ignore if mock backend
    }
    setMember(null);
    setSessionStatus("unauthenticated");
    window.location.assign("/auth/login");
  };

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
    member && (member.role === "department_admin" || member.role === "coordinator")
      ? member.department_id
      : member &&
        (member.role === "super_admin" || member.role === "dean") &&
        activeDepartmentId
      ? activeDepartmentId
      : null;

  const myAssignedIds =
    member?.role === "coordinator"
      ? assignments
          .filter((a) => a.user_id === member.user_id)
          .map((a) => a.category_id)
      : [];

  const { modules: filteredModules, categories: filteredCategories } =
    member?.role === "coordinator"
      ? filterModulesAndCategoriesForCoordinator(
          dynamicModules,
          dynamicCategories,
          scopedModuleDeptId,
          myAssignedIds
        )
      : filterModulesAndCategoriesForDepartment(
          dynamicModules,
          dynamicCategories,
          scopedModuleDeptId
        );

  const visibleModules = sortModulesOrderWise(filteredModules);
  const visibleCategories = sortCategoriesOrderWise(filteredCategories, visibleModules);

  const scopedOverview = filterOverviewByVisibleCategories(
    overview,
    visibleCategories,
    scopedModuleDeptId
  );

  const totalCommittedRecords = scopedOverview.reduce(
    (sum, item) => sum + Number(item.records || 0),
    0
  );

  const totalInputCategories = visibleCategories.filter(
    (c) => !["guidance", "analytics"].includes(c.view)
  );
  const activeInputCategoryIds = new Set(totalInputCategories.map((c) => c.id));

  const coveredCategoriesCount = new Set(
    scopedOverview
      .filter(
        (item) =>
          Number(item.records || 0) > 0 &&
          activeInputCategoryIds.has(item.category_id)
      )
      .map((i) => i.category_id)
  ).size;

  const totalInputCategoriesCount = totalInputCategories.length;

  const findCategoryById = useCallback(
    (id: string) => visibleCategories.find((c) => c.id === id),
    [visibleCategories]
  );

  return (
    <PlatformContext.Provider
      value={{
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
        categoryById: findCategoryById,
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
      }}
    >
      {children}
    </PlatformContext.Provider>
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
