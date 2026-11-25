"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { createClient } from "@/lib/supabase/client";
import {
  Membership,
  Role,
  modules,
  categories,
  categoryById,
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
  const [activeCycleId, setActiveCycleId] = useState("");
  const [activeDepartmentId, setActiveDepartmentId] = useState("");
  const [overview, setOverview] = useState<OverviewMetric[]>([]);
  const [auditLogs, setAuditLogs] = useState<ServerAuditEvent[]>([]);
  const [members, setMembers] = useState<Membership[]>([]);
  const [evidence, setEvidence] = useState<ServerEvidenceItem[]>([]);
  const [assignments, setAssignments] = useState<
    Array<{ user_id: string; category_id: string }>
  >([]);
  const [configHistory, setConfigHistory] = useState<ServerConfigRow[]>([]);
  const [branding, setBranding] = useState<PlatformBranding>(initialBranding);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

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

  const refreshWorkspace = useCallback(async () => {
    setIsLoadingData(true);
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
      setMember(activeMember);
      setAuthError(null);
      setSessionStatus("authenticated");

      if (activeMember.department_id) {
        setActiveDepartmentId(activeMember.department_id);
      }

      const query = `&cycle=${encodeURIComponent(activeCycleId)}&department=${encodeURIComponent(
        activeMember.department_id || activeDepartmentId
      )}`;

      const [bootRes, ovRes, auditRes] = await Promise.all([
        fetch("/api/portal?action=bootstrap", { cache: "no-store" }),
        activeMember.role !== "developer"
          ? fetch(`/api/portal?action=overview${query}`, { cache: "no-store" })
          : Promise.resolve(null),
        fetch(`/api/portal?action=audit&page=0${query}`, { cache: "no-store" }),
      ]);

      if (bootRes.ok) {
        const boot = await bootRes.json();
        setDepartments(boot.departments || []);
        setCycles(boot.cycles || []);
        setAssignments(boot.assignments || []);
        setConfigHistory(boot.configHistory || []);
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
      } else {
        const bootErr = await bootRes.json().catch(() => ({}));
        setDataError(bootErr.error || "Unable to bootstrap workspace.");
      }

      if (ovRes && ovRes.ok) {
        const ovData = await ovRes.json();
        setOverview(ovData.data || []);
      }

      if (auditRes.ok) {
        const aData = await auditRes.json();
        setAuditLogs(aData.data || []);
      }

      if (
        activeMember.role === "super_admin" ||
        activeMember.role === "department_admin"
      ) {
        const memRes = await fetch("/api/portal?action=members", {
          cache: "no-store",
        });
        if (memRes.ok) {
          const mData = await memRes.json();
          setMembers(mData.data || []);
        }
      }

      if (activeMember.role !== "developer") {
        const evRes = await fetch("/api/portal?action=evidence", {
          cache: "no-store",
        });
        if (evRes.ok) {
          const eData = await evRes.json();
          setEvidence(eData.data || []);
        }
      }
    } catch {
      setDataError("Unable to reach the backend service. Please retry.");
    } finally {
      setIsLoadingData(false);
    }
  }, [activeCycleId, activeDepartmentId, applyPaletteToDom]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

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

  const totalCommittedRecords = overview.reduce(
    (sum, item) => sum + Number(item.records || 0),
    0
  );

  const coveredCategoriesCount = new Set(
    overview.filter((item) => Number(item.records || 0) > 0).map((i) => i.category_id)
  ).size;

  const totalInputCategoriesCount = categories.filter(
    (c) => !["guidance", "analytics"].includes(c.view)
  ).length;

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
        overview,
        auditLogs,
        members,
        evidence,
        assignments,
        configHistory,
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

export { modules, categories, categoryById };
export type { Role, Membership };
